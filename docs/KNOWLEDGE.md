# Architectural knowledge base

Layout Studio takes its planning inputs from an internal knowledge base stored in PostgreSQL. A project only needs a floor size, either from its area or from an uploaded drawing. Workstations, meeting rooms, cabins, phone booths, and the budget are derived from that size and the values below.

Open **Settings → Knowledge** to browse, search, and refine values. `/knowledge` opens that tab.

## Domains

| Domain | What it holds |
| --- | --- |
| Facilities | Which spaces are planned, when each is added, how many, its zone and enclosure, and its furniture kit |
| Space allocation | Area per workstation, meeting mix, amenity sizing, and room width ranges |
| Furniture dimensions | Width, depth, height, capacity, and rate of each furniture item |
| Furniture clearance | Front, back, and side clearance per item, plus aisle and door clearances |
| Adjacency Intelligence | Affinity from -3 (keep apart) to +3 (keep together) and a distance for each pair of spaces |
| Zoning Intelligence | Room band depths and the position, share, privacy, noise, and daylight of each zone |
| Design Map | Floor topology thresholds, the Optimized, Balanced, and Premium strategies, architect schemes, design-review weights, and the default look |
| Cost and scoring | Budget per m², finish multipliers, works rates, and scoring targets |

## Refining values

1. Generate layouts in the studio and review the **Design review** and **Planning intelligence** sections in Insights. Compare shows the design review for options A, B, and C.
2. Change the relevant values in the knowledge base. The live preview redraws a sample floor with unsaved changes.
3. Add a note explaining the change and save. Each save becomes a revision that can be reverted.

The next Generate click in the studio uses the saved values. Each layout records the knowledge base revision it was planned from.

## Storage and API

Tables `knowledge_domains`, `knowledge_entries`, `knowledge_parameters`, and `knowledge_revisions` are created and seeded when the API starts. Refined values survive restarts and updates to the defaults.

| Endpoint | Purpose |
| --- | --- |
| `GET /knowledge` | Every domain, entry, and parameter |
| `PATCH /knowledge` | Save a set of changes with a note |
| `POST /knowledge/reset` | Reset a domain, an entry, or everything |
| `GET /knowledge/revisions` | Refinement history |
| `POST /knowledge/revisions/{id}/revert` | Undo a revision |

Defaults live in `api/app/knowledge_defaults.json` and `web/src/knowledge/defaults.json`. Keep both files identical; the web tests check this. The studio falls back to the built-in defaults when the API is unavailable.
