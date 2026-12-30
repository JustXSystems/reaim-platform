import json
from datetime import datetime
from pathlib import Path
from typing import Literal, get_args
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

FinishLevel = Literal["compact", "standard", "premium"]
ProjectStatus = Literal["draft"]


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    city: str = Field(default="Bengaluru", max_length=80)
    area_sqft: int = Field(default=0, ge=0)
    seats: int = Field(default=0, ge=0)
    density_sqft: int = Field(default=0, ge=0)
    finish_level: FinishLevel = "standard"


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    city: str | None = Field(default=None, max_length=80)
    area_sqft: int | None = Field(default=None, ge=0)
    seats: int | None = Field(default=None, ge=0)
    density_sqft: int | None = Field(default=None, ge=0)
    finish_level: FinishLevel | None = None
    status: ProjectStatus | None = None


class ProjectOut(BaseModel):
    id: UUID
    name: str
    city: str
    area_sqft: int
    seats: int
    density_sqft: int
    finish_level: str
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


OptionId = Literal["A", "B", "C"]
FinishId = Literal["essential", "signature", "premium"]
FloorId = Literal["carpet", "oak", "tiles", "terrazzo"]
AccentId = Literal["sage", "amber", "navy", "clay"]
LightId = Literal["warm", "neutral", "cool"]
WallKind = Literal["glass", "solid", "open"]
DoorSide = Literal["n", "s", "e", "w"]
RoomKind = Literal[
    "meeting",
    "cabin",
    "pantry",
    "reception",
    "lounge",
    "focus",
    "board",
    "training",
    "storeroom",
    "it",
    "wc",
    "menwc",
    "womenwc",
    "accessible",
    "lobby",
    "staircase",
    "fireexit",
    "sitout",
    "housekeep",
    "electrical",
    "wellness",
    "other",
]
FurnitureKind = Literal[
    "desk",
    "bench",
    "task",
    "credenza",
    "exec",
    "meet8",
    "meet4",
    "huddle",
    "high",
    "acoustic",
    "wboard",
    "display",
    "booth",
    "sofa",
    "arm",
    "coffee",
    "recep",
    "counter",
    "fridge",
    "water",
    "island",
    "stool",
    "dining",
    "cafe",
    "store",
    "locker",
    "printer",
    "filing",
    "lockbank",
    "coat",
    "rack",
    "plant",
    "pglass",
    "psolid",
]
EntityKind = RoomKind | FurnitureKind
# Every library item has a dimensions entry in the knowledge base.
FITOUT_KINDS = frozenset(
    entry["key"]
    for domain in json.loads(Path(__file__).with_name("knowledge_defaults.json").read_text(encoding="utf-8"))["domains"]
    if domain["key"] == "dimensions"
    for entry in domain["entries"]
) - set(get_args(FurnitureKind))
KNOWN_KINDS = FITOUT_KINDS | set(get_args(RoomKind)) | set(get_args(FurnitureKind))
ApprovalStatus = Literal["pending", "approved", "changes"]


class StudioEntityIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str = Field(min_length=1, max_length=64)
    k: EntityKind | str
    x: float
    y: float
    r: float = 0
    w: float | None = None
    d: float | None = None
    door: DoorSide | None = None
    wall: WallKind | None = None
    name: str | None = Field(default=None, max_length=80)
    dp: float | None = None
    len: float | None = None

    @field_validator("k", mode="after")
    @classmethod
    def known_kind(cls, value: str) -> str:
        if value not in KNOWN_KINDS:
            raise ValueError(f"Unknown studio item kind: {value}")
        return value


class StudioLayoutIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    W: float = Field(ge=2, le=200)
    D: float = Field(ge=2, le=200)
    ents: list[StudioEntityIn]
    fin: FinishId = "signature"
    notes: list[str] = Field(default_factory=list)


class StudioOptionsIn(BaseModel):
    A: StudioLayoutIn
    B: StudioLayoutIn
    C: StudioLayoutIn


class StudioBriefIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    W: float = Field(ge=2, le=200)
    D: float = Field(ge=2, le=200)
    ws: int = Field(ge=4, le=800)
    meet: int = Field(ge=0, le=8)
    cab: int = Field(ge=0, le=8)
    booth: int = Field(ge=0, le=6)
    budget: float = Field(ge=1_000_000, le=500_000_000)


class StudioLookIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    floor: FloorId
    acc: AccentId
    light: LightId


class StudioMetaIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    proj: str = Field(min_length=1, max_length=40)
    by: str = Field(default="", max_length=24)


class StudioVersionIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    name: str = Field(min_length=1, max_length=60)
    ts: float
    opt: OptionId
    doc: StudioLayoutIn
    ap: dict[str, ApprovalStatus] = Field(default_factory=dict)
    sample: int | None = None


class StudioChatIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    w: int
    t: str = Field(max_length=2000)
    s: str | None = Field(default=None, max_length=1000)


class StudioStateIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    brief: StudioBriefIn
    look: StudioLookIn
    rates: dict[str, float] = Field(default_factory=dict)
    opt: StudioOptionsIn
    cur: OptionId
    vers: list[StudioVersionIn] = Field(default_factory=list)
    chat: list[StudioChatIn] = Field(default_factory=list)
    meta: StudioMetaIn

    @field_validator("rates")
    @classmethod
    def rates_are_non_negative(cls, value: dict[str, float]) -> dict[str, float]:
        if any(rate < 0 for rate in value.values()):
            raise ValueError("Studio rates must be zero or greater")
        return value


class StudioUnderlayIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    src: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=200)
    o: OptionId
    W: float = Field(ge=2, le=200)
    D: float = Field(ge=2, le=200)
    x: float
    y: float
    w: float
    h: float
    op: float = Field(ge=0, le=1)


class StudioDocumentIn(BaseModel):
    document: StudioStateIn
    underlay: StudioUnderlayIn | None = None


class StudioDocumentOut(BaseModel):
    project_id: UUID
    document: dict
    underlay: dict | None
    updated_at: datetime

    model_config = {"from_attributes": True}


class HealthOut(BaseModel):
    status: str
    service: str
    database: str
