import json
import math
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import KnowledgeDomain, KnowledgeEntry, KnowledgeParameter, KnowledgeRevision

DEFAULTS_PATH = Path(__file__).with_name("knowledge_defaults.json")
DEFAULTS = json.loads(DEFAULTS_PATH.read_text(encoding="utf-8"))

router = APIRouter(prefix="/knowledge", tags=["knowledge"])


def seed_knowledge(db: Session) -> None:
    domains = {row.key: row for row in db.scalars(select(KnowledgeDomain))}
    entries = {(row.domain_key, row.key): row for row in db.scalars(select(KnowledgeEntry))}
    parameters = {(row.entry_id, row.key): row for row in db.scalars(select(KnowledgeParameter))}
    seen: set[tuple[int, str]] = set()

    for d_pos, domain_in in enumerate(DEFAULTS["domains"]):
        domain = domains.get(domain_in["key"])
        if domain is None:
            domain = KnowledgeDomain(key=domain_in["key"])
            db.add(domain)
        domain.name = domain_in["name"]
        domain.summary = domain_in["summary"]
        domain.position = d_pos
        db.flush()

        for e_pos, entry_in in enumerate(domain_in["entries"]):
            entry = entries.get((domain.key, entry_in["key"]))
            if entry is None:
                entry = KnowledgeEntry(domain_key=domain.key, key=entry_in["key"])
                db.add(entry)
            entry.name = entry_in["name"]
            entry.summary = entry_in["summary"]
            entry.group = entry_in.get("group", "")
            entry.position = e_pos
            db.flush()

            for p_pos, param_in in enumerate(entry_in["parameters"]):
                seen.add((entry.id, param_in["key"]))
                param = parameters.get((entry.id, param_in["key"]))
                if param is None:
                    param = KnowledgeParameter(entry_id=entry.id, key=param_in["key"], value=param_in["value"], refined=False)
                    db.add(param)
                elif param.type != param_in["type"] or not param.refined:
                    param.value = param_in["value"]
                    param.refined = False
                param.label = param_in["label"]
                param.type = param_in["type"]
                param.unit = param_in.get("unit", "")
                param.minimum = param_in.get("min")
                param.maximum = param_in.get("max")
                param.step = param_in.get("step")
                param.options = param_in.get("options")
                param.rationale = param_in.get("rationale", "")
                param.default_value = param_in["value"]
                param.position = p_pos
    for path, param in parameters.items():
        if path not in seen:
            db.delete(param)
    db.commit()


class ParameterOut(BaseModel):
    key: str
    label: str
    type: str
    unit: str
    min: float | None
    max: float | None
    step: float | None
    options: list[str] | None
    rationale: str
    default: Any
    value: Any
    refined: bool
    updated_at: datetime


class EntryOut(BaseModel):
    key: str
    name: str
    summary: str
    group: str
    parameters: list[ParameterOut]


class DomainOut(BaseModel):
    key: str
    name: str
    summary: str
    entries: list[EntryOut]


class KnowledgeOut(BaseModel):
    revision: int
    domains: list[DomainOut]


class ParameterChange(BaseModel):
    domain: str = Field(min_length=1, max_length=80)
    entry: str = Field(min_length=1, max_length=120)
    key: str = Field(min_length=1, max_length=120)
    value: Any


class KnowledgeUpdate(BaseModel):
    changes: list[ParameterChange] = Field(min_length=1, max_length=2000)
    note: str = Field(default="", max_length=500)


class KnowledgeReset(BaseModel):
    domain: str | None = Field(default=None, max_length=80)
    entry: str | None = Field(default=None, max_length=120)
    note: str = Field(default="Reset to defaults", max_length=500)


class RevisionOut(BaseModel):
    id: int
    note: str
    changes: list[dict]
    created_at: datetime

    model_config = {"from_attributes": True}


def _number(param: KnowledgeParameter, value: Any, integer: bool) -> float | int:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError("must be a number")
    if integer:
        if float(value) != int(value):
            raise ValueError("must be a whole number")
        value = int(value)
    if param.minimum is not None and value < param.minimum:
        raise ValueError(f"must be at least {param.minimum:g}")
    if param.maximum is not None and value > param.maximum:
        raise ValueError(f"must be at most {param.maximum:g}")
    return value


def validate_value(param: KnowledgeParameter, value: Any) -> Any:
    kind = param.type
    if kind == "number":
        return _number(param, value, False)
    if kind == "integer":
        return _number(param, value, True)
    if kind == "boolean":
        if not isinstance(value, bool):
            raise ValueError("must be true or false")
        return value
    if kind == "choice":
        if value not in (param.options or []):
            raise ValueError("is not one of the allowed options")
        return value
    if kind == "text":
        if not isinstance(value, str) or not value.strip() or len(value) > 400:
            raise ValueError("must be text of 1 to 400 characters")
        return value.strip()
    if kind == "list":
        if not isinstance(value, list) or len(value) > 24:
            raise ValueError("must be a list of up to 24 items")
        allowed = param.options or []
        if any(item not in allowed for item in value):
            raise ValueError("contains an item that is not allowed")
        return list(value)
    if kind == "numbers":
        if not isinstance(value, list) or not value or len(value) > 24:
            raise ValueError("must be a list of 1 to 24 numbers")
        return [_number(param, item, True) for item in value]
    raise ValueError("has an unknown type")


def _index(db: Session) -> dict[tuple[str, str, str], KnowledgeParameter]:
    rows = db.execute(select(KnowledgeEntry, KnowledgeParameter).join(KnowledgeParameter, KnowledgeParameter.entry_id == KnowledgeEntry.id))
    return {(entry.domain_key, entry.key, param.key): param for entry, param in rows}


def _snapshot(db: Session) -> KnowledgeOut:
    by_entry: dict[int, list[ParameterOut]] = {}
    for param in db.scalars(select(KnowledgeParameter).order_by(KnowledgeParameter.entry_id, KnowledgeParameter.position)):
        by_entry.setdefault(param.entry_id, []).append(
            ParameterOut(
                key=param.key,
                label=param.label,
                type=param.type,
                unit=param.unit,
                min=param.minimum,
                max=param.maximum,
                step=param.step,
                options=param.options,
                rationale=param.rationale,
                default=param.default_value,
                value=param.value,
                refined=param.refined,
                updated_at=param.updated_at,
            )
        )
    by_domain: dict[str, list[EntryOut]] = {}
    for entry in db.scalars(select(KnowledgeEntry).order_by(KnowledgeEntry.domain_key, KnowledgeEntry.position)):
        by_domain.setdefault(entry.domain_key, []).append(
            EntryOut(key=entry.key, name=entry.name, summary=entry.summary, group=entry.group, parameters=by_entry.get(entry.id, []))
        )
    domains = [
        DomainOut(key=domain.key, name=domain.name, summary=domain.summary, entries=by_domain.get(domain.key, []))
        for domain in db.scalars(select(KnowledgeDomain).order_by(KnowledgeDomain.position))
    ]
    revision = db.scalar(select(func.max(KnowledgeRevision.id))) or 0
    return KnowledgeOut(revision=revision, domains=domains)


def _apply(db: Session, index: dict[tuple[str, str, str], KnowledgeParameter], updates: list[tuple[tuple[str, str, str], Any]], note: str) -> None:
    changes = []
    for path, value in updates:
        param = index[path]
        if param.value == value:
            continue
        changes.append({"domain": path[0], "entry": path[1], "key": path[2], "label": param.label, "from": param.value, "to": value})
        param.value = value
        param.refined = value != param.default_value
    if changes:
        db.add(KnowledgeRevision(note=note.strip(), changes=changes))
        db.commit()


@router.get("", response_model=KnowledgeOut)
def get_knowledge(db: Session = Depends(get_db)) -> KnowledgeOut:
    return _snapshot(db)


@router.patch("", response_model=KnowledgeOut)
def update_knowledge(payload: KnowledgeUpdate, db: Session = Depends(get_db)) -> KnowledgeOut:
    index = _index(db)
    updates = []
    for change in payload.changes:
        path = (change.domain, change.entry, change.key)
        param = index.get(path)
        if param is None:
            raise HTTPException(status_code=404, detail=f"Unknown parameter {'/'.join(path)}")
        try:
            updates.append((path, validate_value(param, change.value)))
        except ValueError as error:
            raise HTTPException(status_code=422, detail=f"{param.label} {error}") from error
    _apply(db, index, updates, payload.note)
    return _snapshot(db)


@router.post("/reset", response_model=KnowledgeOut)
def reset_knowledge(payload: KnowledgeReset, db: Session = Depends(get_db)) -> KnowledgeOut:
    index = _index(db)
    updates = [
        (path, param.default_value)
        for path, param in index.items()
        if (payload.domain is None or path[0] == payload.domain) and (payload.entry is None or path[1] == payload.entry)
    ]
    _apply(db, index, updates, payload.note)
    return _snapshot(db)


@router.get("/revisions", response_model=list[RevisionOut])
def list_revisions(limit: int = 50, db: Session = Depends(get_db)) -> list[KnowledgeRevision]:
    limit = max(1, min(limit, 200))
    return list(db.scalars(select(KnowledgeRevision).order_by(KnowledgeRevision.id.desc()).limit(limit)))


@router.post("/revisions/{revision_id}/revert", response_model=KnowledgeOut)
def revert_revision(revision_id: int, db: Session = Depends(get_db)) -> KnowledgeOut:
    revision = db.get(KnowledgeRevision, revision_id)
    if revision is None:
        raise HTTPException(status_code=404, detail="Revision not found")
    index = _index(db)
    updates = []
    for change in revision.changes:
        path = (change["domain"], change["entry"], change["key"])
        param = index.get(path)
        if param is None:
            continue
        try:
            updates.append((path, validate_value(param, change["from"])))
        except ValueError:
            continue
    _apply(db, index, updates, f"Reverted revision {revision_id}")
    return _snapshot(db)
