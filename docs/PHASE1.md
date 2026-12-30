# Phase 1 scope

Included now as the working prototype:

- Floor plan upload as DWG, DXF, PDF, or image, including the bundled commercial sample pack. DWG and DXF files keep CAD vectors. The structure is read from wall hatches, partition faces, glazing, and door swings, and rooms keep their true shape. Drawn furniture is left out. PDF and image plans still trace from the raster.
- Three layout options from a brief
- 2D editing with a furniture library
- Live 3D view
- Early cost estimate and BOQ
- Save, compare, and download

This repository runs Layout Studio as a Next.js application, with a project dashboard, FastAPI project record, and studio documents saved in PostgreSQL.

Out of Phase 1:

- Photoreal renders
- Final budgets and BOQs
- Vendor marketplace and bids
- Purchase orders and payments
- Site tracking, safety, and ESG

Target for the production Phase 1 studio: January 2027, after client floor plans and planning rules are confirmed.
