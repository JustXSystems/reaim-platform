# Architecture

The platform is split so the design studio, geometry engine, and project record can grow independently.

```
Browser  →  Next.js web (:3005)
                │
                ▼
           FastAPI (:8000)
                │
                ▼
           PostgreSQL (:5433)
```

| Layer | Choice | Role |
| --- | --- | --- |
| Web | Next.js, React, TypeScript, Tailwind | Dashboard and studio shell |
| Current studio | `prototype/design-studio.html` | Working Layout Studio prototype served at `/layout-studio.html` |
| Planned 2D/3D | Konva.js, Three.js | Production editor once the prototype is migrated |
| API | FastAPI, Pydantic | Projects, health, later layout jobs |
| Data | PostgreSQL | Project record and future revisions |
| Planned geometry | Python, OR-Tools, Shapely | Constraint layout generation |

One project record is the source of truth. Drawing geometry is confirmed before generation. Layouts, 2D edits, and 3D views all read from that model. Later BOQ and vendor modules inherit the approved revision id.

Local ports avoid the other JustXSystems apps on this machine: web **3005**, API **8000**, Postgres **5433**.
