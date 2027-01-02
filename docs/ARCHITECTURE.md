# Architecture

ViDiT turns a short brief and a building drawing into three furnished, checked, and priced layouts, each with an A3 blueprint.

This document follows one job through the engine, from the first input to the finished sheet.

1. [The engine in one picture](#1-the-engine-in-one-picture)
2. [System overview](#2-system-overview)
3. [Step 1: the brief](#3-step-1-the-brief)
4. [Step 2: reading the drawing](#4-step-2-reading-the-drawing)
5. [Step 3: building the structural model](#5-step-3-building-the-structural-model)
6. [Step 4: planning the layout](#6-step-4-planning-the-layout)
7. [Step 5: checking building guidelines](#7-step-5-checking-building-guidelines)
8. [Step 6: fittings and cost](#8-step-6-fittings-and-cost)
9. [Step 7: drawing the blueprint](#9-step-7-drawing-the-blueprint)
10. [Worked example](#10-worked-example)
11. [Demo walkthrough](#11-demo-walkthrough)
12. [Current limits](#12-current-limits)
13. [Data, API, and storage](#13-data-api-and-storage)
14. [Module map](#14-module-map)
15. [Running and deploying](#15-running-and-deploying)

## 1. The engine in one picture

```mermaid
flowchart TD
    A["Brief: city, area, headcount, density, finish"] --> E
    B["Building drawing: DWG or DXF"] --> C["Read the CAD vectors"]
    C --> D["Structural model: walls, columns, doors, stairs, rooms, exact areas"]
    P["PDF or image"] --> Q["Trace walls and read labels"]
    D --> E["Space program: desks and rooms needed"]
    Q --> E
    K["Knowledge base: sizes, clearances, adjacency"] --> E
    R["Rule packs: NBC 2016, Karnataka, Bengaluru"] --> E
    E --> F["Plan options A, B, and C"]
    F --> G["Check building guidelines"]
    G --> H["Add fittings and services, price the BOQ"]
    H --> I["A3 blueprint, 2D, 3D, BOQ, DXF"]
```

Four principles explain most of the design:

- **It calculates, it does not guess.** The engine is geometry, rules, and search written in TypeScript. It uses no generative AI model. The same drawing, brief, and scheme give the same layout.
- **The building is never altered.** Walls, columns, doors, and rooms read from a CAD drawing stay fixed. Only the interior is planned.
- **One model feeds every view.** The blueprint, 2D plan, 3D view, BOQ, and exports all read the same layout document.
- **Gaps are reported.** Unclosed walls, estimated lines, unnamed rooms, and desks that do not fit are listed in the notes.

## 2. System overview

```
Browser: studio and layout engine
        │
        ▼
Next.js web (:3005)  →  FastAPI (:8000)  →  PostgreSQL (:5433)
```

| Layer | Technology | Role |
| --- | --- | --- |
| Web | Next.js 16, React 19, TypeScript, Tailwind | Dashboard and Layout Studio |
| Layout engine | TypeScript, in the browser | Reading drawings, planning, checking, quantities, blueprint |
| CAD reading | LibreDWG (WebAssembly), own DXF reader, in a web worker | DWG and DXF geometry |
| Geometry | Clipper2 | Exact polygon union, difference, and offset |
| PDF and images | pdf.js, Tesseract OCR | Page rendering, labels, printed sizes |
| 2D and 3D | SVG, Three.js | Plan, blueprint, and 3D views |
| API | FastAPI, Pydantic, SQLAlchemy | Projects, studio documents, knowledge, rules |
| Data | PostgreSQL with JSONB | Projects, layouts, knowledge base, rule packs |

**The source drawing is not uploaded.** It is opened and read in the browser. The server stores the result: the layout, the structural model, the structural linework, and a preview image.

## 3. Step 1: the brief

The project form asks for the basics:

| Input | Default | Range or choices |
| --- | --- | --- |
| Project name | | |
| City | Bengaluru | Selects the rule packs |
| Finish | Standard | Compact, Standard, Premium |
| Carpet area | 4,200 sq ft | |
| Headcount | 40 | 4 to 800 in the studio |
| Density | 105 sq ft per person | 20 to 250 |

Changing area or headcount recalculates the density. The engine then works out meeting rooms, cabins, phone booths, and a starting budget from the area and the knowledge base.

**With a building drawing, the measured building takes over.** The carpet area is read from the drawing, not from the form:

```
headcount = measured carpet area (sq ft) ÷ density (sq ft per person)
```

A headcount given by a person is always respected, including the one on the project form. The Project tab shows both figures, and **Plan for N people** switches to the number the floor is for.

The building details used by the checks can also be set: occupancy, construction type, height, floor level, sprinklers, ceiling height, staircases, exits, and washroom fixtures.

## 4. Step 2: reading the drawing

| Format | How it is read | Limit | Best for |
| --- | --- | --- | --- |
| DWG, DXF | CAD vectors, to the structural model in step 3 | 100 MB | Real buildings of any shape |
| PDF | Page rendered, walls traced, text labels read | 40 MB | Quick studies when no CAD file exists |
| PNG, JPEG, WebP, SVG | Walls traced, labels read by OCR | 40 MB | Scans and pictures |

RVT, IFC, and SKP files are declined with advice to export DWG or DXF. Binary DXF and password-protected PDFs are also declined.

### CAD files

1. A web worker opens the file, so the page stays usable while it is read, and reading can be cancelled.
2. The DWG version is checked, then LibreDWG decodes the file. DXF goes through our own reader. Both produce the same internal database, so everything after this point is shared.
3. Furniture, lighting, and layers that are off or frozen are skipped early.
4. Blocks are expanded up to 8 levels deep, and paper space is ignored.
5. Lines are sorted into walls, openings, fixtures, hatches, and text labels.

The import dialog then shows a preview, the real width, the labels found, and any warnings. The user confirms the scale before anything is converted.

### PDF and image files

The page is rendered at up to 3,200 px. The engine finds the ink, pairs the lines into walls, finds openings, and fills the spaces between them on a 0.1 m grid. The result is a set of rectangular rooms, named from the labels.

This route is approximate, even for a PDF exported from CAD. **Use DWG or DXF when accuracy matters.**

## 5. Step 3: building the structural model

This is the core of the CAD route. It turns loose lines into a building.

```mermaid
flowchart LR
    A["Sorted CAD lines"] --> B["Units and main plan"]
    B --> C["Columns and walls"]
    C --> D["Stairs, shafts, doors, glazing"]
    D --> E["Close the outline"]
    E --> F["Rooms and exact areas"]
    F --> G["Structural model"]
```

| Stage | What the engine does |
| --- | --- |
| **Units** | Reads mm, cm, m, inches, or feet. If the unit is missing or impossible, door sizes are used to work out the scale. |
| **Main plan** | If a sheet holds several plans, the largest is imported and the import says how many there were. |
| **Wall layers** | Recognised by layer name, in English, German, French, Spanish, and Portuguese. If names do not lead to a building, walls are found by shape: parallel lines 0.06 to 0.42 m apart. |
| **Columns** | Compact solid shapes and circles. |
| **Walls** | The two faces of each wall are paired, at any angle or curve. |
| **Tables on wall layers** | An outline that stands clear of every wall, is too deep to be one, and has chairs around it is read as a table and reported. |
| **Stairs and shafts** | At least 5 evenly spaced treads make a stair. Crossed diagonals make a shaft. |
| **Doors** | Read from swing arcs, leaves, and sliding sets, with hinge, width, and direction. |
| **Outline** | Door openings are sealed for the calculation. Other gaps are closed only where a printed room depends on it. |
| **Rooms** | Each enclosed space becomes a polygon and takes its printed name. Where two names share one space, the line between them is estimated and reported. |
| **Areas** | Gross area to the outer face. Net carpet area to the inner wall faces. |

Overlays run on a whole-number 0.1 mm grid, which avoids rounding faults, and results are stored to 1 mm.

### The structural model

The result is called a `Shell` in the code. It holds:

- building outline, gross area, and net area
- walls, split into building walls and partitions
- columns, glazing, stairs, and washroom fixtures
- doors, with type, width, angle, and leaves
- rooms, with name, type, polygon, area, and size
- a list of everything that was unclear

It is not changed after import. At this point the studio shows the **bare building** as a blueprint titled "Building structure". A check dialog lists its size, rooms, doors, and open questions, so the reading can be confirmed before planning starts.

## 6. Step 4: planning the layout

**Generate layouts** produces three options together. On a drawn floor each option is planned in its own worker, so the page stays usable, and each option appears as soon as it is ready. Cancel stops the rest.

| Option | Character |
| --- | --- |
| A Optimized | Efficient desk blocks and a compact arrival |
| B Balanced | Assigned desks with a mix of meeting and focus rooms |
| C Premium | Wider aisles, larger desks, and a more generous arrival |

Each option also follows one of six architect schemes from the knowledge base, such as a social court or a daylight plan. Generating again moves to the next schemes.

### On a CAD building

```mermaid
flowchart TD
    A["Space program: needed, less what is already drawn"] --> B["Furnish named rooms"]
    B --> C["Reserve walking lanes from the doors"]
    C --> D["Keep turning space outside the doors"]
    D --> E["Add missing rooms along the walls"]
    E --> F["Fill the open floor with desk blocks"]
    F --> G["Open any way the furniture closed"]
    G --> H{"Enough desks?"}
    H -- "No: closer spacing, then fewer rooms" --> F
    H -- Yes --> I["Layout and notes"]
```

1. **Space program.** Works out the desks, meeting rooms, cabins, reception, pantry, IT, and storage needed, then subtracts rooms already on the drawing.
2. **Named rooms.** A room called "Meeting Room 6 Pax" gets a meeting table. A team room gets desks for the seats in its name. If the largest table that fits seats fewer people than the name says, the notes give both numbers. Rooms without a clear name are left empty and listed.
3. **Walking lanes.** A shortest-path search (Dijkstra) links the outside doors to every room. Lanes are 1.5 m wide in A and B, and 1.8 m in C. A turning circle is kept free outside every door the empty building can already serve.
4. **Missing rooms.** Added as polygons along real walls, using inner walls first so desks keep the windows. A cabin is left out when no free wall is close enough to an exit. Any other room is left out when it would narrow a way the building already offers.
5. **Desk blocks.** The free floor is sampled every 0.1 m. Rows follow the long straight walls and the column grid. Curve chords do not set the desk direction. A round plate keeps one principal axis, and loose seating follows the glass only on a curved facade. Pillars keep a working clearance. The planner compares block lengths and aisle widths, and uses dynamic programming to choose the row positions. Rows at right angles to the windows are preferred, to limit screen glare. A clear strip is kept along the facade.
6. **Collision check.** Every item is tested by its true outline against walls, columns, door swings, lanes, and other items. Anything that does not fit is not placed.
7. **Open ways.** After the desks are in, a block slides towards one wall when that opens a way the furniture made narrower than the empty building. Only then is the item in the way taken out. Desks that gave way are placed again where a small block still fits.
8. **Shortfall.** If desks are short, the floor is planned again at closer spacing, then with fewer added rooms. Premium keeps its 1.4 m desks and wide aisles. The notes name every room left out.

### Without a drawing

The engine draws the floor itself from the area:

1. Rules become limits first: corridor, aisle, door, exit, travel distance, and minimum room sizes.
2. The floor is classed as compact, wide, deep, square, or campus, and rooms are arranged in bands around the open floor. Escape corridors and washrooms are reserved.
3. Several arrangements are tried for each option, including mirrored and reversed ones.
4. The best is chosen by guideline results first, then missing rooms, then an 11-point design review covering arrival, privacy, adjacency, acoustics, zoning, daylight, services, walking, escape, proportion, and walls.

### From a PDF or image

The traced rooms and walls are kept, named from their labels, and furnished.

## 7. Step 5: checking building guidelines

Rules are data, not code. The city selects the packs, and **the stricter limit wins** where they overlap:

| Pack | Version | Rules |
| --- | --- | --- |
| India, NBC 2016 | 2026.3 | 42 |
| Karnataka | 2026.1 | 10 |
| Bengaluru | 2026.1 | 9 |

The checker measures the layout itself:

- walking distance from every point to the nearest exit
- clear width along routes and at doors
- number of people, room sizes, and washroom fixtures
- access for wheelchair users

Each check ends as pass, fail, warning, needs input, manual review, or not applicable. Fails can be highlighted on the plan.

On a layout drawn by the engine, failing items can be repaired automatically. On a CAD building the walls are never changed. Each open guideline is compared with the same building standing empty, and is marked as coming from the building, from the layout, or from missing information. The planner is built so the layout does not add a failure of its own. What remains says plainly that the building, or the information the drawing does not give, is the reason. Auto-fix does not edit a drawn building.

These checks support an architect's review. They are not a statutory approval. See [`COMPLIANCE.md`](COMPLIANCE.md).

## 8. Step 6: fittings and cost

Once the furniture is placed, the engine adds:

- accessories and wall fittings
- lights, air conditioning, sprinklers, detectors, Wi-Fi, and CCTV points
- exit signs and extinguishers

Quantities are counted from the layout and priced into a BOQ with GST. If the total is over budget, a leaner set of fittings is tried. A layout can still exceed the budget after that, and the BOQ shows it.

Rates are samples until they are replaced with the client's own.

## 9. Step 7: drawing the blueprint

The blueprint is a true-scale A3 landscape sheet (420 × 297 mm) drawn as vectors from the layout document.

1. **Scale.** The largest standard scale that fits is chosen, from 1:50 to 1:500.
2. **Drawing order.** Floor and cores, added rooms, furniture, then walls, columns, glazing, and doors, so the structure always reads clearly.
3. **Names.** Placed inside each room and kept off columns and other names.
4. **Dimensions.** In millimetres, along the real outer faces, including angled and curved sides.
5. **Side panel.** Room schedule with sizes and areas, notes, and the title block with project, drawing number, scale, and date.
6. **Key.** A building key before planning, and a furniture key with quantities after it.

Each sheet is marked "Not for construction". It can be viewed in blue or as a white print.

| Export | Contents |
| --- | --- |
| Blueprint PDF, SVG, PNG | The A3 sheet |
| Plan DXF | Structure, rooms, furniture, and services on separate layers, for CAD teams |
| Plan SVG, PNG | The 2D plan |
| BOQ XLSX, CSV | Quantities, rates, GST, and total |
| Compliance CSV | Every check with its result |
| 3D PNG | The current 3D view |
| Project JSON | The whole project, to open again later |

## 10. Worked example

A real office floor with a curved front, given as a 1.1 MB DWG. The brief was Bengaluru, Standard finish, 105 sq ft per person. Times are for the engine alone on a development machine.

**Read from the drawing in 6.0 s**

| Item | Result |
| --- | --- |
| Overall size | 60.5 × 41.7 m |
| Gross area | 1,993.0 m² |
| Net carpet area | 1,829.8 m² (19,695 sq ft) |
| Columns | 34 |
| Doors | 33 |
| Rooms and spaces | 44, of which 31 have printed names |
| Washroom fixtures | 12 WCs, 7 basins, 5 urinals |
| Listed for review | 7 unnamed spaces and 1 estimated line |

**Headcount:** 19,695 ÷ 105 = **187 people**

**Planned in 104.2 s, with fittings added in 1.8 s**

| | A Optimized | B Balanced | C Premium |
| --- | --- | --- | --- |
| Desks placed | 187 of 187 | 179 of 187 | 152 of 187 |
| Clashes | 0 | 0 | 0 |
| Desk width | 1.4 m | 1.2 m | 1.4 m |
| Between worktops | 1.9 m | 1.9 m | 2.1 m |
| Cross aisles | 1.6 m | 1.6 m | 1.9 m |
| Rooms added | 0 | 0 | 0 |
| Rooms left out | 7 | 7 | 7 |
| BOQ at sample rates | ₹4.14 crore | ₹4.96 crore | ₹5.77 crore |
| Against a ₹5.42 crore budget | Within | Within | Over |

The table shows the trade-off: keeping the ways as open as the empty building leaves fewer desks on Balanced and Premium, and no extra meeting room or cabin on this floor. Premium also keeps its 1.4 m desks and wide aisles.

**Guidelines:** of 42 checks on each option, 17 pass, 8 need attention, 3 are warnings, 3 need more information, and 11 need manual review. The 8 that need attention all come from the building.

**Blueprint:** A3 at 1:250.

Another real floor gave 186 of 186 desks in all three options. A third gave 92 of 92 on Balanced, and 89 and 91 on Optimized and Premium, because the ways stay as open as the empty building. None of the three floors had a clash.

## 11. Demo walkthrough

| Step | Do this | Point to make |
| --- | --- | --- |
| 1 | Create a project with city, area, headcount, density, and finish | A few inputs are enough to start |
| 2 | Choose **Import plan** and select the DWG | The file is read in the browser and is not uploaded |
| 3 | Check the preview and width, then **Convert to 2D and 3D** | The user confirms the scale |
| 4 | Review the check dialog and confirm | Unclear items are listed, not hidden |
| 5 | Open **Blueprint** | This is the bare building with true shape, areas, and columns |
| 6 | In the Project tab, choose **Plan for N people** | Headcount comes from the measured area and the density |
| 7 | Choose **Generate layouts** | Three options are planned together, and the page stays usable |
| 8 | Switch between A, B, and C, then open **Compare** | Same building and people, different priorities |
| 9 | Open the notes and the compliance panel | Every shortfall and guideline is explained |
| 10 | Open **3D** and **BOQ** | They use the same model as the blueprint |
| 11 | Export the Blueprint PDF and Plan DXF | The result goes straight to the design team |

Step 6 matters: without it, the headcount from the project form is used, even on a much larger floor.

## 12. Current limits

- **Planning time.** A large CAD floor can take more than a minute. The page stays usable, shows which options are ready, and can be cancelled.
- **Guidelines on CAD floors.** The ones that still need attention come from the building or from missing information. A guideline the layout itself causes is treated as a planning fault and is cleared before the layout is shown.
- **Layouts without a drawing.** Escape corridors, washrooms, and rooms are placed first, so fewer desks than requested may fit. The notes give the number.
- **Very dense briefs.** Desks come first, so some cabins and meeting rooms may be left out. Premium keeps its 1.4 m desks and wide aisles, so it may place fewer desks than requested. The notes say so and point to A and B.
- **PDF and images.** Rooms are approximate and rectangular.
- **Drawings without doors.** The engine cannot confirm a way into those rooms and says so.

## 13. Data, API, and storage

A layout is one document, saved for each of the three options:

| Field | Meaning |
| --- | --- |
| `W`, `D` | Overall size in metres |
| `ents` | Rooms, furniture, fittings, and services |
| `shell` | The structural model, when a CAD building was imported |
| `exits` | Exit positions |
| `fin`, `fit` | Finish, and the level of fittings |
| `made` | Rooms added by the engine, which the next Generate may redesign |
| `notes` | What was done, and what did not fit |

Rooms drawn by hand are kept when layouts are generated again.

| Endpoint | Purpose |
| --- | --- |
| `/health` | Service health |
| `/projects` | Create, read, update, and delete projects |
| `/projects/{id}/studio` | Read, save, and clear the studio document |
| `/knowledge` | Planning parameters and their revisions. The web route opens **Settings → Knowledge**. |
| `/compliance/rules` | Rule packs |
| `/settings` | Studio controls, NBC Karnataka Bengaluru rule switches, and the planning knowledge base. Each page can turn Intelligence on or off. |

Base Plan, Blueprint, 2D, 3D, Render, and Slider open on a full-screen canvas so the floor can use the whole window. The project toolbar peeks from the top, and options A, B, and C peek from the bottom, so they stay available without reserving a strip of the drawing. Hover an edge, tap Tools or A B C, or press T and O. Pin keeps a dock open. Double-click the drawing, press F, or use Full screen to enter or leave. A drag, a room-corner double-click, sketching, or a tool click does not toggle the mode, even if that corner is removed by the same double-click. Double-clicking the Slider handle still toggles full screen, because a drag of that handle does not. Esc closes an open dock, then leaves full screen when nothing is selected. The last choice is kept. Settings can turn that full-screen layout off.

- **Saving.** Changes are saved automatically, with a copy in the browser. There are 60 undo steps and up to 40 versions, with Client, Architect, and Finance approval.
- **Knowledge base.** Eight domains cover facilities, allocation, dimensions, clearances, adjacency, zoning, design schemes, and cost. Values can be edited without changing code. See [`KNOWLEDGE.md`](KNOWLEDGE.md).
- **Offline fallback.** If the API cannot be reached, built-in knowledge and rule packs are used.
- **Access.** The API has no sign-in of its own. Pre-production is protected by a password at nginx.

The Copilot tab understands simple typed requests such as "60 seats, 4 cabins, premium" by matching patterns, and updates the brief. It does not use a language model.

Base Plan sits before Blueprint and shows the converted empty building: outer face, walls, rooms, cores, and fixtures, with no generated interior. That drawing stays the same when options A, B, and C change.

Slider compares the floor with a draggable wipe. Each side can show Base Plan, Blueprint, 2D, 3D, Render, the uploaded drawing, or the previous layout, and each furnished side can use option A, B, or C. The toolbar can play the wipe, swap sides, open all four views, compare before and after, or slide top to bottom. Zoom, pan, pinch, and the arrow keys stay on the comparison canvas. Settings has a Slider group so each of those tools can be shown, hidden, enabled, or disabled.

The project panel on the left holds the project name, inputs, feasibility, and Generate Layouts. Drawing conversion notes and the planning note stay off that panel. The panel collapses to a slim rail so the floor can use the extra width, and the last open or closed choice is kept. Settings can hide the collapse control.

Settings lists every live page, view, section, button, function, and action. Each control can be shown or hidden, and left visible while disabled. Planning Intelligence has a master switch, one switch for each check, and a placement switch for each page so Knowledge, Base Plan, Blueprint, 2D, 3D, Render, Slider, Plan your space, option cards, and Profile can show or hide the report independently. Settings itself stays available so a hidden control can be restored.

## 14. Module map

Paths are under `web/src/studio` unless shown.

| Stage | Modules |
| --- | --- |
| Brief | `document.ts`, `catalog.ts`, `web/src/knowledge/rules.ts` |
| File intake | `importPlan.ts`, `ImportDialog.tsx`, `cadFile.ts`, `cadWorker.ts`, `readCad.ts` |
| CAD reading | `importDwg.ts`, `dwgLean.ts`, `importDxf.ts`, `cadDatabase.ts` |
| Structural model | `cadDraw.ts`, `cadInfer.ts`, `cadShell.ts`, `planGeometry.ts`, `shell.ts`, `cadRooms.ts` |
| PDF and images | `tracePlan.ts`, `scanPlan.ts`, `planLabels.ts`, `furnishPlan.ts` |
| Planning on a CAD building | `spaceProgram.ts`, `furnishShell.ts`, `deskBlocks.ts`, `collide.ts`, `planFile.ts`, `planWorker.ts`, `web/src/compliance/pinch.ts`, `web/src/compliance/ways.ts` |
| Planning without a drawing | `program.ts`, `layout.ts`, `architects.ts`, `review.ts`, `serviceRooms.ts` |
| Guidelines | `web/src/compliance`: `resolve.ts`, `constraints.ts`, `facts.ts`, `evaluate.ts`, `cause.ts`, `generate.ts`, `repair.ts` |
| Fittings and cost | `outfit.ts`, `analysis.ts` |
| Blueprint and views | `sheet.ts`, `shellSvg.ts`, `shellLabels.ts`, `draw.ts`, `sceneGraph.ts`, `studioFeatures.ts` |
| Editing | `editPlan.ts`, `PlanCanvas.tsx`, `sketchMeasure.ts`, `SketchOverlay.tsx` |
| Exports | `exportPlan.ts` |
| API | `api/app` |

## 15. Running and deploying

Local ports avoid the other JustXSystems apps on the same machine: web **3005**, API **8000**, Postgres **5433**.

Pre-production is at https://justxsystems.com/vidit, served under a base path. Links and files get it from `web/src/lib/paths.ts`, and it is set when the app is built.

```
Browser  →  nginx  ─┬─  scripts, DWG reader, samples: files on disk, compressed in advance
                    ├─  /vidit/api  →  FastAPI  →  PostgreSQL
                    └─  /vidit      →  Next.js
```

Releases are built on a developer machine and started beside the live one. nginx switches to a release once it is healthy, and goes back if it does not answer properly. See [`DEPLOYMENT.md`](DEPLOYMENT.md).
