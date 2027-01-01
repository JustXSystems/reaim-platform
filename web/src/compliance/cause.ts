import { isRoom } from "@/studio/catalog";
import { shellRoomOf } from "@/studio/shell";
import type { LayoutDoc } from "@/studio/types";
import type { Facts } from "./facts";
import { doorTargets } from "./measures/egress";
import { deskTargets, wayWidths, widthGoal } from "./ways";
import type { Cause, ComplianceReport, RuleResult } from "./types";

/**
 * On a building read from a drawing, says where each open guideline comes from: the building itself, the layout, or
 * information the drawing does not give. The layout is compared with the same building standing empty.
 */

/** Parts of the building that no layout changes. */
const FIXED: Record<string, string> = {
  "egress.exit.count": "The drawing shows too few ways out. Another exit is a change to the building.",
  "egress.exit.width": "The exit door on the drawing is narrower than required.",
  "egress.exit.swing": "The exit doors on the drawing open this way.",
  "egress.exit.capacity": "The exits on the drawing are too narrow for this many people. Widen them, or plan for fewer people.",
  "egress.stair.capacity": "The staircases are part of the building. Add one, or plan for fewer people.",
  "fire.exit.height": "The ceiling height is part of the building.",
  "fire.exit.door.height": "The door height is part of the building.",
  "access.toilet.size": "The toilets are drawn at this size.",
  "space.ceiling.height": "The ceiling height is part of the building.",
  "space.toilet.area": "The toilets are drawn at this size.",
  "sanitation.wc.count": "The toilets are part of the building. Add fixtures, or plan for fewer people.",
  "sanitation.fixtures": "The washrooms are part of the building. Add fixtures, or plan for fewer people.",
  "space.washroom.program": "The washrooms are part of the building.",
  "space.lobby.area": "The drawing shows no lift lobby of this size.",
  "space.stair.room": "The staircases are part of the building.",
  "space.sitout.area": "The drawing shows no sit-out of this size.",
};
const ASSUMED = "The drawing shows no way out, so the exit positions are assumed. Place the real exits to check this.";
const WAYS = new Set(["egress.corridor.width", "access.route.width", "access.walking.clearance", "access.aisle.width"]);
/** Lengths over the whole floor. Where the empty building is already too long, no layout makes it pass. */
const LENGTHS = new Set(["egress.travel.distance", "egress.deadend.length"]);

/** The building as drawn, without furniture or rooms added to it. */
export function emptyBuilding(doc: LayoutDoc): LayoutDoc {
  return { ...doc, ents: doc.ents.filter((entity) => isRoom(entity) && shellRoomOf(doc.shell, entity)) };
}

const open = (result?: RuleResult) => result?.status === "fail" || result?.status === "warning";
const show = (value: number, unit?: string) => `${Math.round(value * 100) / 100}${unit ? ` ${unit}` : ""}`;

function causeOf(result: RuleResult, before: RuleResult | undefined, facts: Facts, bare: Facts): { cause: Cause; reason: string } | null {
  if (result.status === "needs_input") return { cause: "missing", reason: "The drawing does not give this information." };
  if (!open(result)) return null;
  if (FIXED[result.topic]) return result.assumed ? { cause: "missing", reason: ASSUMED } : { cause: "building", reason: FIXED[result.topic] };

  let made: string[];
  if (WAYS.has(result.topic)) {
    const need = result.required ?? 0;
    const targets = result.topic === "access.aisle.width" ? deskTargets(facts.doc.ents) : doorTargets(facts, result.topic === "access.walking.clearance" ? 0.4 : need / 2);
    const [now, empty] = [wayWidths(facts, need, targets), wayWidths(bare, need, targets)];
    made = targets.map((target) => target.id).filter((id) => now.get(id)! < widthGoal(need, facts.grid.g, empty.get(id) ?? 0) - 0.005);
  } else if (LENGTHS.has(result.topic)) {
    made = open(before) ? [] : result.entityIds;
  } else {
    made = result.entityIds.filter((id) => !before?.entityIds.includes(id));
  }
  // A way the empty building already offers is a layout problem when furniture or an added room narrows it,
  // including the link between exits that the room-door check does not see.
  if (made.length || !open(before)) {
    const rest = result.entityIds.length - made.length;
    return { cause: "layout", reason: open(before) && rest > 0 && made.length ? `${made.length} of these ${made.length === 1 ? "comes" : "come"} from the layout. The other ${rest} ${rest === 1 ? "is" : "are"} the same in the empty building.` : "The empty building meets this. The furniture or an added room is the reason." };
  }
  if (result.assumed) return { cause: "missing", reason: ASSUMED };
  const [value, empty] = [result.measured, before?.measured];
  const extra = LENGTHS.has(result.topic) && value !== undefined && empty !== undefined && value - empty > 1 ? ` Walking around the furniture adds ${show(value - empty, result.unit)}.` : "";
  return { cause: "building", reason: empty !== undefined && open(before) && result.unit ? `The empty building already fails this, at ${show(empty, result.unit)}.${extra}` : "The building as drawn does not allow more." };
}

export function withCauses(results: RuleResult[], before: RuleResult[], facts: Facts, bare: Facts): RuleResult[] {
  return results.map((result) => {
    const found = causeOf(result, before.find((item) => item.topic === result.topic), facts, bare);
    return found ? { ...result, ...found } : result;
  });
}

export const CAUSE_LABELS: Record<Cause, string> = { building: "Building", layout: "Layout", missing: "Missing information" };

/** Counts of open guidelines by cause, for example "7 come from the building and 1 from missing information". */
export function causeSummary(report: ComplianceReport) {
  const count = (cause: Cause) => report.results.filter((result) => result.status === "fail" && result.cause === cause).length;
  const parts = ([["building", "the building"], ["layout", "the layout"], ["missing", "missing information"]] as const)
    .flatMap(([cause, words]) => (count(cause) ? [`${count(cause)} from ${words}`] : []));
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
}
