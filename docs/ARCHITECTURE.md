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
| CAD ingest | LibreDWG, DXF reader, Clipper2 | Both formats feed one structural engine (`cadDatabase.ts`, `cadDraw.ts`, `cadShell.ts`). Walls and doors are found by layer name first. When the names do not lead to a building, `cadInfer.ts` finds them by shape and works out missing or impossible units from the doors, and the import says so. A sheet with several plans imports the largest. Overlays run on a whole-number 0.1 mm grid. The result is a `Shell`: outline, walls, glazing, columns, doors, stairs, shafts, fixtures, and room polygons with clear areas. The layout keeps it as `shell`, unchanged after import, and every view draws from it (`shellSvg.ts`, `shellLabels.ts`, `sceneGraph.ts`, `exportPlan.ts`). PDF and images still trace from the raster. |
| Large drawings | `cadFile.ts`, `cadWorker.ts`, `readCad.ts`, `dwgLean.ts` | DWG and DXF files up to 100 MB are read in the browser, in a worker, so the page stays usable and reading can be cancelled. The file is never uploaded. `dwgLean.ts` takes only what the structural engine needs from LibreDWG. Pictures and PDFs are limited to 40 MB. |
| Drawn buildings | `spaceProgram.ts`, `deskBlocks.ts`, `furnishShell.ts`, `collide.ts`, `outfit.ts`, `editPlan.ts` | Generate furnishes a `Shell` without changing it. The headcount follows the measured carpet area and the density unless someone gives one. `spaceProgram.ts` works out the rooms and desks needed, less those already drawn, and reports where the area goes. Team rooms take the seats in their names, and `deskBlocks.ts` packs the open floor with whole desk blocks. It compares directions, block lengths, and aisle widths, and leads the walking lanes through the aisles. Items take the direction of their room or wall and are kept only where their true outline is clear of walls, columns, doors, and walking lanes. Rooms added on open floors are polygons. Rooms drawn or reshaped by hand are kept when Generate runs again. |

One project record is the source of truth. Drawing geometry is confirmed before generation. Layouts, 2D edits, and 3D views all read from that model. Later BOQ and vendor modules inherit the approved revision id.

Local ports avoid the other JustXSystems apps on this machine: web **3005**, API **8000**, Postgres **5433**.

## Pre-production

https://justxsystems.com/vidit serves the app under a base path. Links and files get it from `web/src/lib/paths.ts`, and it is set when the app is built.

```
Browser  →  nginx  ─┬─  scripts, DWG reader, samples: files on disk, compressed in advance
                    ├─  /vidit/api  →  FastAPI  →  PostgreSQL
                    └─  /vidit      →  Next.js
```

Releases are built on a developer machine and started beside the live one. nginx switches to a release once it is healthy, and goes back if it does not answer properly. See [`DEPLOYMENT.md`](DEPLOYMENT.md).
