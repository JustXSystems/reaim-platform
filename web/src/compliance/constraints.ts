import type { LayoutLimits } from "@/studio/types";
import { DEFAULT_DOOR_WIDTH, DEFAULT_EXIT_WIDTH, assumedExitCount } from "./context";
import { ruleLimit } from "./evaluate";
import { occupantLoad } from "./facts";
import { param } from "./measures/types";
import { activePacks, matches, resolveRules, type Scope } from "./resolve";
import type { BuildingContext, RulePack } from "./types";

const round2 = (value: number) => Math.max(0, Math.ceil(value * 100 - 1e-6) / 100);

/** Water closets needed for an office population split evenly between men and women. */
export function waterClosets(occupants: number, perMale = 25, perFemale = 15) {
  const male = Math.ceil(occupants / 2);
  const female = Math.ceil(occupants / 2);
  return Math.ceil(male / perMale) + Math.ceil(female / perFemale);
}

/** Floor area that comfortably holds a set of water closets, basins, and circulation. */
export function toiletAreaFor(closets: number, perCloset = 3.2) {
  return closets * perCloset;
}

export function constraintsFor(W: number, D: number, seats: number, context: BuildingContext, packs: RulePack[] = activePacks()): LayoutLimits {
  const area = W * D;
  const occupants = occupantLoad(area, seats);
  const scope: Scope = { context, area, occupants };
  const rules = resolveRules(scope, packs);
  const limit = (topic: string, fallback: number) => ruleLimit(rules, scope, topic, fallback);
  const find = (topic: string) => rules.rules.find((rule) => rule.topic === topic && matches(rule.appliesWhen, scope));

  const exitCount = context.exits.length || Math.max(assumedExitCount(W, D), limit("egress.exit.count", 2));
  const capacity = limit("egress.exit.capacity", 0);
  const exitWidth = round2(Math.max(DEFAULT_EXIT_WIDTH, limit("egress.exit.width", 1), capacity / exitCount));

  const corridorRule = find("egress.corridor.width");
  const per = corridorRule?.limit?.per;
  const corridor = per ? Math.max(per.min ?? 0, (occupants / exitCount) * per.factor) : limit("egress.corridor.width", 1.5);

  const sanitation = find("sanitation.wc.count");
  const closets = context.sharedToilets ? 0 : waterClosets(occupants, sanitation ? param(sanitation, "perMale", 25) : 25, sanitation ? param(sanitation, "perFemale", 15) : 15);
  const toilet = find("access.toilet.size");
  const accessibleToilet = toilet ? { w: param(toilet, "width", 2.2), d: param(toilet, "depth", 2.3) } : null;

  return {
    corridor: round2(Math.max(corridor, limit("access.route.width", 0))),
    aisle: round2(limit("access.aisle.width", 0.9)),
    door: round2(Math.max(DEFAULT_DOOR_WIDTH, limit("access.door.width", DEFAULT_DOOR_WIDTH))),
    exitWidth,
    exitCount,
    travel: round2(limit("egress.travel.distance", 30)),
    roomMin: round2(limit("space.cabin.width", 1)),
    roomArea: round2(limit("space.cabin.area", 3)),
    toiletArea: round2(toiletAreaFor(closets, sanitation ? param(sanitation, "areaPerCloset", 3.2) : 3.2)),
    accessibleToilet,
    exits: context.exits.map(({ x, y, width }) => ({ x, y, width })),
    core: context.core.map(({ x, y, w, d }) => ({ x, y, w, d })),
    reserve: true,
  };
}
