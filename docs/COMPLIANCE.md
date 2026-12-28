# Building compliance

Layout Studio plans and checks every layout against building guidelines. Open **Compliance** in the right panel of the studio to see which guidelines are followed.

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
6. Run `npm test` in `web`. The compliance tests validate every bundled pack.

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
