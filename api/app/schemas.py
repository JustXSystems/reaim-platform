from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

FinishLevel = Literal["compact", "standard", "premium"]


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    city: str = Field(default="Bengaluru", max_length=80)
    area_sqft: int = Field(default=0, ge=0)
    seats: int = Field(default=0, ge=0)
    finish_level: FinishLevel = "standard"


class ProjectOut(BaseModel):
    id: UUID
    name: str
    city: str
    area_sqft: int
    seats: int
    finish_level: str
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class HealthOut(BaseModel):
    status: str
    service: str
    database: str
