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
| Web | Next.js, React, TypeScript, Tailwind | Dashboard and Layout Studio |
| Studio UI | Reusable React components | Brief, library, 2D plan, 3D view, BOQ, compare, versions |
| Studio engine | TypeScript modules | Layout generation, clash checks, quantities, drawing |
| 2D/3D | SVG plan, Three.js | Interactive editing and preview |
| API | FastAPI, Pydantic | Projects, health, studio documents |
| Data | PostgreSQL | Project record, studio revisions, and the architectural knowledge base |
| Knowledge | `web/src/knowledge`, `api/app/knowledge.py` | Planning parameters that drive layout generation |
| CAD ingest | LibreDWG, DXF reader, JSTS | DWG/DXF vectors stay in drawing millimetres. Wall hatches, partitions, and door openings rebuild room polygons. PDF and images still trace from the raster. |

One project record is the source of truth. Drawing geometry is confirmed before generation. Layouts, 2D edits, and 3D views all read from that model. Later BOQ and vendor modules inherit the approved revision id.

Local ports avoid the other JustXSystems apps on this machine: web **3005**, API **8000**, Postgres **5433**.
