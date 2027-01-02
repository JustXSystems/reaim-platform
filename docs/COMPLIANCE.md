# Building compliance

Layout Studio plans and checks every layout against building guidelines. Open **Compliance** in the right panel of the studio to see which guidelines are followed.

## Using the Compliance panel

Open **Settings → Rules** to turn NBC 2016, Karnataka, and Bengaluru guidelines on or off. A city or state rule that is off falls back to its parent pack. The saved flags apply to planning and to the Compliance panel.

1. Choose the ruleset at the top of the Compliance panel, then enter occupancy, construction type, height, floor level, sprinklers, ceiling height, and tenant staircase count. Turn on Free space, Walking paths, Room sizes, and Clear widths to check those layers on the 2D plan.
2. Place the real exits on the 2D plan, or keep the assumed exits. Add fixed core areas and columns that layouts must avoid. Tenant staircases are checked at about 150 persons each; assumed door exits are not counted as stairs.
3. Select a guideline to see its measured and required values, its clause, and the affected rooms or route on the plan. On a building read from a drawing, an open guideline also says whether it comes from the building, the layout, or missing information.
4. Use **Auto-fix this layout** to settle every issue the layout can change. On a drawn building the walls stay as they are, so auto-fix does not edit the plan. **Fix all options** and the matching button on Compare do the same for A, B, and C together. **Apply and rebuild** fixes one guideline. **Repair in place** only edits a layout the engine drew, and **Regenerate** draws new architect schemes.
5. When headcount exceeds the tenant staircases, **Plan for N people** redraws the options at the headcount the stairs can serve. It appears only when the code occupant load of the floor also fits.

## Auto-fix

Auto-fix tries candidate changes for each issue, measures the layout again, and keeps only improvements. It edits the current drawing first and redraws it when an edited plan still fails, or when redrawing around new exits keeps more workstations.

- Exits: adds a remote exit, widens exits in the 250 mm steps that count toward capacity, and sets outward swing.
- Routes: clears a direct path through furniture, opens narrow corridors, turns blocked doors, moves furniture in from the facade, and thins blocked aisles.
- Rooms: enlarges undersized cabins and pantries, and moves a far cabin nearer an exit by moving its door or swapping uses with another room.

Rooms on uploaded plans, partitions, washrooms, and stairs are not moved or resized. On a building read from a drawing, every open guideline is compared with the same building standing empty. The panel then says that the building, the layout, or missing information is the reason. Limits of the building itself, such as ceiling height, staircases, and washroom fixtures, are listed for the developer. Changed exits are shared by all three options and need confirmation from the developer and fire consultant. **Undo** reverts a run.

Results update after every edit. Compare shows the results for options A, B, and C, saved versions keep their report, and exports include a compliance summary. **Export → Compliance report CSV** downloads every result, including a Cause column on a drawn building.

| Status | Meaning |
| --- | --- |
| Followed | The measured value meets the limit |
| Not followed | A mandatory guideline is not met |
| Advisory | A recommended guideline is not met |
| Needs input | A building detail is missing |
| Manual review | The engine cannot measure this guideline |
| Not applicable | The guideline does not apply to this floor |

## What is checked

NBC 2016 rules cover exits, travel distance, dead ends, escape capacity, corridor and door widths, cabin size, the 18.5 m route from the farthest point in a cabin, ceiling height, compartmentation, and separate men's and women's washrooms. Karnataka and Bengaluru packs tighten some of these. The same panel also checks pantry size, accessible toilets, lift lobby, stairwell, sit-out, free walking space, and walking-path width.

Three checks come from workplace planning practice and are cited that way: about 150 persons per tenant staircase (a 1.5 m stair at the NBC rate of 10 mm per person), 1.2 m secondary passages (NBC requires 0.75 m), and 650 mm along the facade. They are enforced like mandatory rules.

Compare marks each option **NBC compliant** or **Does not comply with NBC** and says when checks still need building details.

## Washrooms and service rooms

When toilets are not shared with the building core, generated layouts reserve a compact service core and place men's and women's washrooms, an accessible toilet, a stairwell, a lift lobby, an emergency exit, and support rooms such as housekeeping. Rooms sit with their long side along the wall, and a second row keeps a walk at the active corridor width so every door opens onto a clear route. The reserve is applied once so reception, pantry, meetings, cabins, and the work floor stay in the plan. On a wide floor, arrival and quiet rooms pack away from one facade so a side strip stays free. After that draw, remaining cabins and meetings needed for the workplace program, then store, IT, training, housekeeping, electrical, sit-out, and wellness, take free walls first. Leftover meetings, cabins, and focus rooms fill what is left without blocking exits or door walks. Candidate arrangements keep the fuller compliant program before the design-review score is compared. Accessible toilets take width and depth from the resolved NBC, Karnataka, or BBMP rule. Washrooms grow with occupant load, gender split, and WC, urinal, and basin counts. Drinking-water points follow the pack rate. Karnataka keeps a 1.5 m accessible route and Bengaluru keeps a 1.8 m route while the floor is drawn. Fixture counts follow NBC 2016 Part 9 Table 1. Uploaded plans keep their drawn washrooms; empty washrooms are furnished with cubicles, WCs, urinals, and basins.

The studio still counts WC, EWC, wash-basin, and accessible-toilet labels across an uploaded drawing, including forms such as `4 EWC`, `WB: 3`, and named fixture blocks in DXF files.

- EWC is read as a European water closet and counts as an ordinary WC. Accessible toilets are recognised from labels such as Accessible, Disabled, Handicap, or PWD.
- NBC 2016 Part 9 Table 1 sets one WC per 25 men and per 15 women and one wash basin per 25 of each. The split is even unless you enter the share of women.
- Each result reports a shortfall, an excess, or compliance. Unknown counts wait for input under **Building details**, and confirmed counts override the drawing.

## How the engine works

- `web/src/compliance/packs.json` holds the rules as data. Each rule names a topic, a source clause, a measure, and a limit.
- `resolve.ts` chains the packs for a jurisdiction, skips rules turned off in Settings, and merges rules that share a topic.
- `ruleState.ts` stores which NBC, Karnataka, and Bengaluru rules stay on. Planning workers receive the same flags.
- `facts.ts` measures the layout once: occupants, exits, doors, and walking distances on a grid.
- `measures/` turns those facts into one value per rule, and `evaluate.ts` builds the report.
- `cause.ts` compares an open guideline on a drawn building with the same building standing empty, and records whether the building, the layout, or missing information is the reason.
- `ways.ts` and `pinch.ts` measure the ways to desks and doors, so the planner can keep every way as wide as the empty building allows.
- `constraints.ts` converts every measurable rule into limits for the layout generator, including corridor, exit, accessible-toilet, and fixture rates from the active pack.
- `web/src/studio/layout.ts` plans like a civil architect: exits, travel, dead-end corridors, escape width, accessibility, cabin size, and pantry size are set before rooms are drawn.
- `generate.ts` checks the drawn layout, tightens those limits if a fixable guideline fails, and redraws. On a CAD building it furnishes the floor and reports the cause of each remaining guideline. `repair.ts` clears blocked routes in place. `apply.ts` holds the candidate fixes for each guideline.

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

Tables `compliance_packs` and `compliance_rules` are created and seeded when the API starts. A published pack version cannot be changed or deleted. To revise rules, add the pack again with a new `version` and `effectiveFrom`. The newest published version in effect is used. Tests pin the content of each published version, so a change needs a new version and a later date.

| Endpoint | Purpose |
| --- | --- |
| `GET /compliance/rules` | Every published pack in effect |
| `GET /compliance/rules?jurisdiction=in-ka-bengaluru` | The chain of packs for a jurisdiction id or city name |
| `GET /compliance/rules?on=2030-01-01` | The packs in effect on a given date |

The studio falls back to the bundled packs when the API is unavailable or serves an older version.

These checks support early planning. A licensed architect must confirm the final design with the local authority.
