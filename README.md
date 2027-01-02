# ViDiT Platform

Layout Studio and commercial fit-out platform for **ViDiT**, built by **JustXSystems**.

| | |
|--|--|
| **Client** | ViDiT |
| **Phase 1** | Layout Studio — brief or floor plan to an editable 2D/3D design |
| **Stack** | Next.js · FastAPI · PostgreSQL |
| **Repo** | https://github.com/JustXSystems/reaim-platform |

## Documentation

| Goal | Document |
|------|----------|
| Product | [`docs/PRODUCT.md`](docs/PRODUCT.md) |
| Architecture | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| Phase 1 scope | [`docs/PHASE1.md`](docs/PHASE1.md) |
| Knowledge base | [`docs/KNOWLEDGE.md`](docs/KNOWLEDGE.md) |
| Building compliance | [`docs/COMPLIANCE.md`](docs/COMPLIANCE.md) |
| Pre-production | [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |

## Local development

```bash
copy .env.example .env
docker compose up -d
python -m venv api\.venv
api\.venv\Scripts\pip install -r api\requirements.txt
npm install --prefix web
```

Start the API and web app in two terminals:

```bash
api\.venv\Scripts\python -m uvicorn app.main:app --app-dir api --reload --host 0.0.0.0 --port 8000
npm run dev --prefix web -- --port 3005
```

- Layout Studio: http://localhost:3005
- Studio alias: http://localhost:3005/studio
- Knowledge base: http://localhost:3005/settings?tab=knowledge
- API health: http://127.0.0.1:8000/health

Commercial floor-plan samples for upload testing live in [`web/public/samples`](web/public/samples). The pack includes architect scans, CAD images, PDF sheets, DXF drawings, and a DWG sample, with suggested sizes in `catalog.json`. Layout Studio reads DWG in the browser with LibreDWG and reads DXF with its own parser, then sends both through one structural engine. It keeps the building only: outer face, base walls, partitions, glazing, columns, doors, stairs, lifts, shafts, sanitary fixtures, and named rooms of any shape with their clear areas. Furniture and equipment are left out, because interiors are generated in the studio. Boundaries the drawing leaves open are estimated and listed for checking after conversion. The plan, Base Plan, blueprint, 3D, slider, areas, quantities, exits, and DXF export all follow the drawn shape, and the converted floor stays empty until you generate an interior. Base Plan stays in front of Blueprint so the empty building can be compared with the furnished layout. PDF and image plans still use raster tracing.

GitHub Actions runs API tests, web lint, TypeScript checks, and the Next.js build on pull requests and `main`.

## Layout

```
web/         Next.js Layout Studio
api/         FastAPI project API
prototype/   Original Layout Studio HTML reference
deploy/      Pre-production setup and deployment
docs/        Product and architecture notes
```
