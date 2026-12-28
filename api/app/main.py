from contextlib import asynccontextmanager
from uuid import UUID

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.compliance import router as compliance_router
from app.compliance import seed_compliance
from app.db import Base, SessionLocal, engine, get_db
from app.knowledge import router as knowledge_router
from app.knowledge import seed_knowledge
from app.models import CompliancePack, KnowledgeDomain, Project, StudioDocument
from app.schemas import HealthOut, ProjectCreate, ProjectOut, ProjectUpdate, StudioDocumentIn, StudioDocumentOut
from app.settings import settings


_knowledge_seeded = False
_compliance_seeded = False


def seed_if_empty() -> None:
    global _knowledge_seeded, _compliance_seeded
    Base.metadata.create_all(bind=engine)
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE projects ADD COLUMN IF NOT EXISTS density_sqft INTEGER NOT NULL DEFAULT 0"))
    db = SessionLocal()
    try:
        if not _knowledge_seeded or db.scalar(select(KnowledgeDomain.key).limit(1)) is None:
            seed_knowledge(db)
            _knowledge_seeded = True
        if not _compliance_seeded or db.scalar(select(CompliancePack.id).limit(1)) is None:
            seed_compliance(db)
            _compliance_seeded = True
        if db.scalar(select(Project.id).limit(1)) is None:
            db.add(
                Project(
                    name="Corporate office pilot",
                    city="Bengaluru",
                    area_sqft=4200,
                    seats=40,
                    density_sqft=105,
                    finish_level="standard",
                    status="draft",
                )
            )
            db.commit()
    finally:
        db.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    seed_if_empty()
    yield


app = FastAPI(title="ReAIM AI API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(knowledge_router)
app.include_router(compliance_router)


@app.get("/health", response_model=HealthOut)
def health(db: Session = Depends(get_db)) -> HealthOut:
    try:
        db.execute(text("SELECT 1"))
        database = "ok"
    except Exception:
        database = "unavailable"
    return HealthOut(status="ok" if database == "ok" else "degraded", service="reaim-api", database=database)


@app.get("/projects", response_model=list[ProjectOut])
def list_projects(db: Session = Depends(get_db)) -> list[Project]:
    return list(db.scalars(select(Project).order_by(Project.created_at.desc())))


@app.post("/projects", response_model=ProjectOut, status_code=201)
def create_project(payload: ProjectCreate, db: Session = Depends(get_db)) -> Project:
    project = Project(**payload.model_dump())
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


@app.get("/projects/{project_id}", response_model=ProjectOut)
def get_project(project_id: UUID, db: Session = Depends(get_db)) -> Project:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


@app.patch("/projects/{project_id}", response_model=ProjectOut)
def update_project(project_id: UUID, payload: ProjectUpdate, db: Session = Depends(get_db)) -> Project:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(project, field, value)
    db.commit()
    db.refresh(project)
    return project


@app.delete("/projects/{project_id}", status_code=204)
def delete_project(project_id: UUID, db: Session = Depends(get_db)) -> None:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    studio = db.get(StudioDocument, project_id)
    if studio is not None:
        db.delete(studio)
    db.delete(project)
    db.commit()


def get_project_or_404(project_id: UUID, db: Session) -> Project:
    project = db.get(Project, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


@app.get("/projects/{project_id}/studio", response_model=StudioDocumentOut)
def get_studio_document(project_id: UUID, db: Session = Depends(get_db)) -> StudioDocument:
    get_project_or_404(project_id, db)
    studio = db.get(StudioDocument, project_id)
    if studio is None:
        raise HTTPException(status_code=404, detail="Studio document not found")
    return studio


@app.put("/projects/{project_id}/studio", response_model=StudioDocumentOut)
def save_studio_document(
    project_id: UUID, payload: StudioDocumentIn, db: Session = Depends(get_db)
) -> StudioDocument:
    get_project_or_404(project_id, db)
    document = payload.document.model_dump(mode="json")
    underlay = payload.underlay.model_dump(mode="json") if payload.underlay is not None else None
    studio = db.get(StudioDocument, project_id)
    if studio is None:
        studio = StudioDocument(project_id=project_id, document=document, underlay=underlay)
        db.add(studio)
    else:
        studio.document = document
        studio.underlay = underlay
    db.commit()
    db.refresh(studio)
    return studio


@app.delete("/projects/{project_id}/studio", status_code=204)
def delete_studio_document(project_id: UUID, db: Session = Depends(get_db)) -> None:
    get_project_or_404(project_id, db)
    studio = db.get(StudioDocument, project_id)
    if studio is not None:
        db.delete(studio)
        db.commit()
