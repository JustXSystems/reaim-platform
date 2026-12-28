# Building compliance

Layout Studio plans and checks every layout against building guidelines. Open **Compliance** in the right panel of the studio to see which guidelines are followed.

## Using the Compliance panel

1. Enter the building details: jurisdiction, occupancy, construction type, height, floor level, sprinklers, ceiling height, and tenant staircase count.
2. Place the real exits on the 2D plan, or keep the assumed exits. Add fixed core areas and columns that layouts must avoid. Tenant staircases are checked at about 150 persons each; assumed door exits are not counted as stairs.
3. Select a guideline to see its measured and required values, its clause, and the affected rooms or route on the plan.
4. Use **Apply and rebuild** to fix one guideline and redraw the layout. Use **Fix each guideline** to walk every failing check, then rebuild. **Repair this layout** clears blocked routes in place, and **Regenerate** draws new architect schemes.

Results update after every edit. Compare shows the results for options A, B, and C, saved versions keep their report, and exports include a compliance summary. **Export → Compliance report CSV** downloads every result.

| Status | Meaning |
| --- | --- |
| Followed | The measured value meets the limit |
| Not followed | A mandatory guideline is not met |
| Advisory | A recommended guideline is not met |
| Needs input | A building detail is missing |
| Manual review | The engine cannot measure this guideline |
| Not applicable | The guideline does not apply to this floor |

## How the engine works

- `web/src/compliance/packs.json` holds the rules as data. Each rule names a topic, a source clause, a measure, and a limit.
- `resolve.ts` chains the packs for a jurisdiction and merges rules that share a topic.
- `facts.ts` measures the layout once: occupants, exits, doors, and walking distances on a grid.
- `measures/` turns those facts into one value per rule, and `evaluate.ts` builds the report.
- `constraints.ts` converts every measurable rule into limits for the layout generator.
- `web/src/studio/layout.ts` plans like a civil architect: exits, travel, dead-end corridors, escape width, accessibility, sanitation, cabin size, and pantry size are set before rooms are drawn.
- `generate.ts` checks the drawn layout, tightens those limits if a guideline fails, and redraws. `repair.ts` clears blocked routes in place.

## Jurisdictions

Rule packs are layered from country to state to city. Each pack extends its parent, and the stricter limit wins unless a rule is marked `override`.

| Pack | Extends | Source |
| --- | --- | --- |
| `in` India | | NBC 2016 |
| `in-ka` Karnataka | `in` | Karnataka Municipal Corporations Model Building Bye-Laws 2017 |
| `in-ka-bengaluru` Bengaluru | `in-ka` | BBMP Building Bye-Laws 2003 |

A project's city selects its pack. Cities without their own pack use their state pack, and other cities use the India pack.

## Adding a city pack

1. Add a pack to `web/src/compliance/packs.json` with a unique `id` such as `in-ka-mysuru`, `extends` set to the state pack, and `jurisdiction.city`.
2. List lowercase spellings of the city in `aliases`.
3. Set `version`, `effectiveFrom` (`YYYY-MM-DD`), and `status: "published"`.
4. Add only the rules the city changes or introduces. Reuse an existing `topic` to tighten a parent rule, or choose a new `topic` for a new guideline.
5. Give every rule a `source.code` and `source.clause`, and a `measure` from `web/src/compliance/measures`. Use `manual` for guidelines the engine cannot measure.
6. Copy the file to `api/app/compliance_packs.json` and run `npm test` in `web`. The compliance tests validate every bundled pack and check that both files match.

```json
{
  "id": "in-ka-mysuru",
  "name": "Mysuru",
  "version": "2024.1",
  "jurisdiction": { "country": "IN", "state": "KA", "city": "Mysuru" },
  "aliases": ["mysuru", "mysore"],
  "extends": "in-ka",
  "effectiveFrom": "2024-01-01",
  "status": "published",
  "rules": [
    {
      "topic": "access.route.width",
      "title": "Accessible route width",
      "summary": "Corridors on accessible routes are at least 1.8 m wide.",
      "category": "access",
      "severity": "mandatory",
      "source": { "code": "Local bye-law", "clause": "1.0" },
      "measure": "access.routeWidth",
      "limit": { "op": ">=", "value": 1.8, "unit": "m" }
    }
  ]
}
```

## Storage and API

Tables `compliance_packs` and `compliance_rules` are created and seeded when the API starts. A published pack version cannot be changed or deleted. To revise rules, add the pack again with a new `version` and `effectiveFrom`. The newest published version in effect is used.

| Endpoint | Purpose |
| --- | --- |
| `GET /compliance/rules` | Every published pack in effect |
| `GET /compliance/rules?jurisdiction=in-ka-bengaluru` | The chain of packs for a jurisdiction id or city name |
| `GET /compliance/rules?on=2030-01-01` | The packs in effect on a given date |

The studio falls back to the bundled packs when the API is unavailable.

These checks support early planning. A licensed architect must confirm the final design with the local authority.
