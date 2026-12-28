import hashlib
import json
import logging
from datetime import date
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import CompliancePack, ComplianceRule

PACKS_PATH = Path(__file__).with_name("compliance_packs.json")
PACKS: list[dict[str, Any]] = json.loads(PACKS_PATH.read_text(encoding="utf-8"))["packs"]

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/compliance", tags=["compliance"])

IMMUTABLE_SQL = """
CREATE OR REPLACE FUNCTION compliance_pack_immutable() RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'draft' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'UPDATE'
     AND (NEW.status = OLD.status OR (OLD.status = 'published' AND NEW.status = 'retired'))
     AND (to_jsonb(NEW) - 'status' - 'position') = (to_jsonb(OLD) - 'status' - 'position') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Published compliance pack %@% is immutable', OLD.key, OLD.version;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION compliance_rule_immutable() RETURNS trigger AS $$
DECLARE
  parent_status TEXT;
BEGIN
  SELECT status INTO parent_status FROM compliance_packs
  WHERE id = CASE WHEN TG_OP = 'INSERT' THEN NEW.pack_id ELSE OLD.pack_id END;
  IF parent_status IS NOT NULL AND parent_status <> 'draft' THEN
    RAISE EXCEPTION 'Rules of a published compliance pack are immutable';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS compliance_pack_immutable ON compliance_packs;
CREATE TRIGGER compliance_pack_immutable BEFORE UPDATE OR DELETE ON compliance_packs
FOR EACH ROW EXECUTE FUNCTION compliance_pack_immutable();

DROP TRIGGER IF EXISTS compliance_rule_immutable ON compliance_rules;
CREATE TRIGGER compliance_rule_immutable BEFORE INSERT OR UPDATE OR DELETE ON compliance_rules
FOR EACH ROW EXECUTE FUNCTION compliance_rule_immutable();
"""


def checksum(pack: dict[str, Any]) -> str:
    body = {key: value for key, value in pack.items() if key != "status"}
    return hashlib.sha256(json.dumps(body, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


def _rule_row(pack_id: int, rule: dict[str, Any], position: int) -> ComplianceRule:
    source = rule["source"]
    return ComplianceRule(
        pack_id=pack_id,
        topic=rule["topic"],
        title=rule["title"],
        summary=rule["summary"],
        category=rule["category"],
        severity=rule["severity"],
        source_code=source["code"],
        source_clause=source["clause"],
        source_url=source.get("url"),
        measure=rule["measure"],
        applies_when=rule.get("appliesWhen"),
        requires=rule.get("requires"),
        limit=rule.get("limit"),
        params=rule.get("params"),
        merge=rule.get("merge"),
        suggestion=rule.get("suggestion"),
        position=position,
    )


def store_pack(db: Session, pack: dict[str, Any], position: int = 0) -> CompliancePack:
    """Stores a pack version. Published and retired versions are never rewritten."""
    digest = checksum(pack)
    row = db.scalar(select(CompliancePack).where(CompliancePack.key == pack["id"], CompliancePack.version == pack["version"]))
    if row is not None and row.status != "draft":
        if row.checksum != digest:
            logger.warning("Ignoring changes to published compliance pack %s@%s; publish a new version", row.key, row.version)
        elif row.status == "published" and pack["status"] == "retired":
            row.status = "retired"
        return row
    if row is None:
        row = CompliancePack(key=pack["id"], version=pack["version"], status="draft")
        db.add(row)
    else:
        db.execute(delete(ComplianceRule).where(ComplianceRule.pack_id == row.id))
    row.name = pack["name"]
    row.jurisdiction = pack["jurisdiction"]
    row.aliases = pack.get("aliases")
    row.extends = pack.get("extends")
    row.effective_from = date.fromisoformat(pack["effectiveFrom"])
    row.reviewed_by = pack.get("reviewedBy")
    row.checksum = digest
    row.position = position
    db.flush()
    db.add_all(_rule_row(row.id, rule, index) for index, rule in enumerate(pack["rules"]))
    db.flush()
    row.status = pack["status"]
    db.flush()
    return row


def seed_compliance(db: Session) -> None:
    db.execute(text(IMMUTABLE_SQL))
    for position, pack in enumerate(PACKS):
        store_pack(db, pack, position)
    db.commit()


def _rule_out(rule: ComplianceRule) -> dict[str, Any]:
    source: dict[str, Any] = {"code": rule.source_code, "clause": rule.source_clause}
    if rule.source_url:
        source["url"] = rule.source_url
    out: dict[str, Any] = {
        "topic": rule.topic,
        "title": rule.title,
        "summary": rule.summary,
        "category": rule.category,
        "severity": rule.severity,
        "source": source,
        "measure": rule.measure,
    }
    optional = {
        "appliesWhen": rule.applies_when,
        "requires": rule.requires,
        "limit": rule.limit,
        "params": rule.params,
        "merge": rule.merge,
        "suggestion": rule.suggestion,
    }
    out.update({key: value for key, value in optional.items() if value is not None})
    return out


def _pack_out(pack: CompliancePack, rules: list[ComplianceRule]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": pack.key,
        "name": pack.name,
        "version": pack.version,
        "jurisdiction": pack.jurisdiction,
        "effectiveFrom": pack.effective_from.isoformat(),
        "status": pack.status,
        "rules": [_rule_out(rule) for rule in rules],
    }
    if pack.aliases is not None:
        out["aliases"] = pack.aliases
    if pack.extends:
        out["extends"] = pack.extends
    if pack.reviewed_by:
        out["reviewedBy"] = pack.reviewed_by
    return out


def active_packs(db: Session, on: date) -> dict[str, CompliancePack]:
    rows = db.scalars(
        select(CompliancePack)
        .where(CompliancePack.status == "published", CompliancePack.effective_from <= on)
        .order_by(CompliancePack.effective_from, CompliancePack.id)
    )
    latest: dict[str, CompliancePack] = {}
    for row in rows:
        latest[row.key] = row
    return dict(sorted(latest.items(), key=lambda item: (item[1].position, item[1].key)))


def find_jurisdiction(packs: dict[str, CompliancePack], value: str) -> CompliancePack | None:
    if value in packs:
        return packs[value]
    key = value.strip().lower()
    for pack in packs.values():
        city = pack.jurisdiction.get("city")
        if city and (city.lower() == key or key in (pack.aliases or [])):
            return pack
    for pack in packs.values():
        if not pack.jurisdiction.get("city") and (pack.name.lower() == key or key in (pack.aliases or [])):
            return pack
    return None


def chain(packs: dict[str, CompliancePack], leaf: CompliancePack) -> list[CompliancePack]:
    out: list[CompliancePack] = []
    seen: set[str] = set()
    pack: CompliancePack | None = leaf
    while pack is not None and pack.key not in seen:
        seen.add(pack.key)
        out.insert(0, pack)
        pack = packs.get(pack.extends) if pack.extends else None
    return out


class ComplianceRulesOut(BaseModel):
    jurisdiction: str | None
    on: date
    packs: list[dict[str, Any]]


@router.get("/rules", response_model=ComplianceRulesOut)
def get_rules(
    jurisdiction: str | None = Query(default=None, max_length=80),
    on: date | None = None,
    db: Session = Depends(get_db),
) -> ComplianceRulesOut:
    day = on or date.today()
    available = active_packs(db, day)
    chosen = list(available.values())
    resolved: str | None = None
    if jurisdiction:
        leaf = find_jurisdiction(available, jurisdiction)
        if leaf is None:
            raise HTTPException(status_code=404, detail=f"No compliance rules for {jurisdiction}")
        chosen = chain(available, leaf)
        resolved = leaf.key
    rules: dict[int, list[ComplianceRule]] = {}
    if chosen:
        rows = db.scalars(
            select(ComplianceRule)
            .where(ComplianceRule.pack_id.in_([pack.id for pack in chosen]))
            .order_by(ComplianceRule.pack_id, ComplianceRule.position)
        )
        for rule in rows:
            rules.setdefault(rule.pack_id, []).append(rule)
    return ComplianceRulesOut(jurisdiction=resolved, on=day, packs=[_pack_out(pack, rules.get(pack.id, [])) for pack in chosen])
