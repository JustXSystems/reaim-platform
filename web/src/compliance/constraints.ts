import type { LayoutLimits } from "@/studio/types";
import { DEFAULT_DOOR_WIDTH, DEFAULT_EXIT_WIDTH, assumedExitCount } from "./context";
import { ruleLimit } from "./evaluate";
import { occupantLoad } from "./facts";
import { countedWidth } from "./measures/egress";
import { waterClosets } from "./measures/interior";
import { param } from "./measures/types";
import { activePacks, matches, resolveRules, type Scope } from "./resolve";
import type { BuildingContext, RulePack } from "./types";

const round2 = (value: number) => Math.max(0, Math.ceil(value * 100 - 1e-6) / 100);

export { waterClosets };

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
  const capacityRule = find("egress.exit.capacity");
  const level = capacityRule?.limit?.per?.factor ?? 0.0065;
  const stair = capacityRule ? param(capacityRule, "stairFactor", 0.01) : 0.01;
  const weight = context.exits.length ? context.exits.reduce((sum, exit) => sum + (exit.kind === "stair" ? level / stair : 1), 0) : exitCount;
  const share = capacity / Math.max(weight, 0.1);
  // Exit capacity counts in 250 mm steps.
  const counted = countedWidth(DEFAULT_EXIT_WIDTH) >= share - 1e-6 ? 0 : Math.ceil(share * 4 - 1e-6) / 4;
  const exitWidth = round2(Math.max(DEFAULT_EXIT_WIDTH, limit("egress.exit.width", 1), counted));
  const travel = limit("egress.travel.distance", 30);
  // The limit runs from the farthest corner, so generators keep the door nearer than that.
  const cabinTravel = limit("space.cabin.exit", travel) - (find("space.cabin.exit")?.params?.fromFarthest ? 4.2 : 0);

  const corridorRule = find("egress.corridor.width");
  const per = corridorRule?.limit?.per;
  const corridor = per ? Math.max(per.min ?? 0, (occupants / exitCount) * per.factor) : limit("egress.corridor.width", 1.5);

  const toiletRule = find("access.toilet.size");
  const accessibleToilet =
    toiletRule && matches(toiletRule.appliesWhen, scope)
      ? { w: round2(param(toiletRule, "width", 2.2)), d: round2(param(toiletRule, "depth", 2.3)) }
      : null;

  return {
    corridor: round2(Math.max(corridor, limit("access.route.width", 0))),
    aisle: round2(Math.max(1.2, limit("access.aisle.width", 1.2))),
    facade: round2(Math.max(0.7, limit("access.facade.clearance", 0.7))),
    door: round2(Math.max(DEFAULT_DOOR_WIDTH, limit("access.door.width", DEFAULT_DOOR_WIDTH))),
    exitWidth,
    exitCount,
    travel: round2(limit("egress.travel.distance", 30)),
    cabinTravel: round2(cabinTravel),
    roomMin: round2(limit("space.cabin.width", 1)),
    roomArea: round2(limit("space.cabin.area", 3)),
    toiletArea: 0,
    toiletMin: round2(limit("space.toilet.area", 1.1)),
    pantryArea: round2(limit("space.pantry.area", 5)),
    pantryWidth: round2(find("space.pantry.area") ? param(find("space.pantry.area")!, "width", 1.8) : 1.8),
    deadEnd: round2(limit("egress.deadend.length", 15)),
    accessibleToilet,
    exits: context.exits.map(({ x, y, width }) => ({ x, y, width })),
    core: context.core.map(({ x, y, w, d }) => ({ x, y, w, d })),
    reserve: true,
  };
}

/** Fixture rates and accessible-toilet size from the active jurisdiction pack. */
export function fixtureRates(W: number, D: number, seats: number, context: BuildingContext, packs: RulePack[] = activePacks()) {
  const area = W * D;
  const occupants = occupantLoad(area, seats);
  const scope: Scope = { context, area, occupants };
  const rules = resolveRules(scope, packs);
  const find = (topic: string) => rules.rules.find((rule) => rule.topic === topic && matches(rule.appliesWhen, scope));
  const closets = find("sanitation.wc.count");
  const fixtures = find("sanitation.fixtures");
  const toilet = find("access.toilet.size");
  return {
    occupants,
    perMale: closets ? param(closets, "perMale", 25) : 25,
    perFemale: closets ? param(closets, "perFemale", 15) : 15,
    perBasin: fixtures ? param(fixtures, "perBasin", 25) : 25,
    perWater: fixtures ? param(fixtures, "perWater", 100) : 100,
    areaPerCloset: closets ? param(closets, "areaPerCloset", 3.2) : 3.2,
    accessible: toilet ? { w: round2(param(toilet, "width", 2.2)), d: round2(param(toilet, "depth", 2.3)) } : null,
  };
}
