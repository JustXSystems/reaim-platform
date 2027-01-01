import { clamp, FINISHES, furnitureSpec, LIMITS, SQFT_PER_M2 } from "@/studio/catalog";
import { boxRing } from "@/studio/geometry";
import type { Brief, Entity, FinishId, FurnitureKind, Look, OptionId, Rect, RoomKind, WallKind } from "@/studio/types";
import { kbBool, kbEntries, kbHas, kbList, kbNum, kbStr } from "./runtime";

export type StrategyKey = "optimized" | "balanced" | "premium";
export const STRATEGY: Record<OptionId, StrategyKey> = { A: "optimized", B: "balanced", C: "premium" };

export const facilityNum = (kind: string, key: string) => kbNum("facilities", kind, key);
export const facilityOn = (kind: string) => (kbHas("facilities", kind, "enabled") ? kbBool("facilities", kind, "enabled") : true);
export const facilityWall = (kind: RoomKind) => kbStr<WallKind>("facilities", kind, "wall");
export const facilityZone = (kind: string) => kbStr("facilities", kind, "zone");
export const facilityKit = (kind: RoomKind) => (kbHas("facilities", kind, "kit") ? kbList<FurnitureKind>("facilities", kind, "kit") : []);

export const alloc = (entry: string, key: string) => kbNum("allocation", entry, key);
export const circ = (key: string) => kbNum("clearance", "circulation", key);
export const band = (key: string) => kbNum("zoning", "bands", key);
export const topo = (key: string) => kbNum("design_map", "topology", key);
export const stratNum = (option: OptionId, key: string) => kbNum("design_map", STRATEGY[option], key);
export const stratBool = (option: OptionId, key: string) => kbBool("design_map", STRATEGY[option], key);

export function densityOf(option: OptionId) {
  return alloc("density", STRATEGY[option]);
}

export function densitySqftOf(option: OptionId = "B") {
  return clamp(Math.round(densityOf(option) * SQFT_PER_M2), ...LIMITS.density);
}

export function densityM2(sqft: number) {
  return Math.max(0.5, sqft / SQFT_PER_M2);
}

export type DensityBand = "dense" | "standard" | "spacious";

export function densityBand(sqft: number): DensityBand {
  if (sqft <= 55) return "dense";
  if (sqft >= 85) return "spacious";
  return "standard";
}

export function clientDensityM2(sqft: number, option: OptionId) {
  const factor = option === "A" ? 0.92 : option === "C" ? 1.12 : 1;
  return Math.round(densityM2(sqft) * factor * 100) / 100;
}

export function carpetSqft(W: number, D: number) {
  return Math.max(0, Math.round(W * D * SQFT_PER_M2));
}

export function aisleOf(option: OptionId) {
  return circ(`aisle_${STRATEGY[option]}`);
}

export function isCompact(W: number, D: number) {
  return Math.min(W, D) < topo("compact_short") || W * D < topo("compact_area");
}

const AMENITIES = new Set<string>(["reception", "lounge", "pantry"]);

export function triggered(kind: RoomKind, seats: number, area: number, amenitiesOnly = false) {
  if (!facilityOn(kind)) return false;
  if (amenitiesOnly && !AMENITIES.has(kind)) return true;
  const minSeats = facilityNum(kind, "min_seats");
  const minArea = facilityNum(kind, "min_area");
  if (!minSeats && !minArea) return true;
  return (minSeats > 0 && seats >= minSeats) || (minArea > 0 && area >= minArea);
}

export function unitsFor(kind: string, seats: number, per = facilityNum(kind, "seats_per_unit")) {
  if (!facilityOn(kind)) return 0;
  const min = facilityNum(kind, "min_count");
  const max = Math.max(min, facilityNum(kind, "max_count"));
  const raw = per > 0 ? Math.ceil(seats / per) : min;
  return clamp(raw, min, max);
}

export function roomWidth(kind: RoomKind) {
  const min = alloc(kind, "min_width");
  const target = kbHas("allocation", kind, "target_width") ? Math.max(min, alloc(kind, "target_width")) : min;
  const max = kbHas("allocation", kind, "max_width") ? alloc(kind, "max_width") : 0;
  return { min, target, max: max > 0 ? Math.max(target, max) : undefined };
}

export function clearanceOf(kind: FurnitureKind) {
  return {
    front: kbNum("clearance", kind, "front"),
    back: kbNum("clearance", kind, "back"),
    side: kbNum("clearance", kind, "side"),
  };
}

export const FRONT_NEGATIVE = new Set<string>(["sofa", "arm", "booth", "meetpod", "boothseat", "sofa2", "sofal", "banquette"]);

/** The strip of floor on the user side of a furniture footprint. */
export function frontZone(box: Rect, kind: string, rotation: number, depth: number): Rect {
  const sign = FRONT_NEGATIVE.has(kind) ? -1 : 1;
  const [fx, fy] = ([[0, sign], [-sign, 0], [0, -sign], [sign, 0]] as const)[rotation & 3];
  return fx !== 0
    ? { x: fx > 0 ? box.x + box.w : box.x - depth, y: box.y + box.d * 0.2, w: depth, d: box.d * 0.6 }
    : { x: box.x + box.w * 0.2, y: fy > 0 ? box.y + box.d : box.y - depth, w: box.w * 0.6, d: depth };
}

/** The same strip for an item at any angle, as an outline on the plan. */
export function frontRing(entity: Entity, depth: number) {
  const spec = furnitureSpec(entity);
  const sign = FRONT_NEGATIVE.has(entity.k) ? -1 : 1;
  return boxRing(entity.x, entity.y, (entity.len || spec.w) * 0.6, depth, entity.r, 0, (sign * ((entity.dep || spec.d) + depth)) / 2);
}

export type AdjacencyRule = { key: string; from: string; to: string; affinity: number; distance: number };

export function adjacencyRules(): AdjacencyRule[] {
  return kbEntries("adjacency")
    .filter((key) => key !== "policy" && kbHas("adjacency", key, "affinity"))
    .map((key) => ({
      key,
      from: kbStr("adjacency", key, "from"),
      to: kbStr("adjacency", key, "to"),
      affinity: kbNum("adjacency", key, "affinity"),
      distance: kbNum("adjacency", key, "distance") || kbNum("adjacency", "policy", "near_distance"),
    }));
}

export function affinity(rules: AdjacencyRule[], a: string, b: string) {
  let total = 0;
  for (const rule of rules) {
    if ((rule.from === a && rule.to === b) || (rule.from === b && rule.to === a)) total += rule.affinity;
  }
  return total;
}

/** Reorders rooms along one wall so neighbouring rooms satisfy adjacency rules. */
export function orderByAdjacency<T extends { k: RoomKind }>(rooms: T[], keepFirst = true): T[] {
  if (rooms.length < 3 || !kbBool("adjacency", "policy", "apply")) return rooms;
  const strength = kbNum("adjacency", "policy", "strength");
  if (strength <= 0) return rooms;
  const rules = adjacencyRules();
  const score = (list: T[]) => {
    let total = 0;
    for (let i = 1; i < list.length; i += 1) total += affinity(rules, list[i - 1].k, list[i].k);
    return total;
  };
  let best = [...rooms];
  let bestScore = score(best);
  const margin = 1 / strength;
  const start = keepFirst ? 1 : 0;
  for (let pass = 0; pass < 4; pass += 1) {
    let improved = false;
    for (let i = start; i < best.length; i += 1) {
      for (let j = start; j < best.length; j += 1) {
        if (i === j) continue;
        const next = [...best];
        const [moved] = next.splice(i, 1);
        next.splice(j, 0, moved);
        const value = score(next);
        if (value - bestScore >= margin - 1e-9) {
          best = next;
          bestScore = value;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return best;
}

export function defaultLook(): Look {
  return {
    floor: kbStr<Look["floor"]>("design_map", "look", "floor"),
    acc: kbStr<Look["acc"]>("design_map", "look", "accent"),
    light: kbStr<Look["light"]>("design_map", "look", "light"),
  };
}

export function seatRange(): [number, number] {
  const min = clamp(facilityNum("workstation", "min_count"), ...LIMITS.ws);
  const max = clamp(Math.max(min, facilityNum("workstation", "max_count")), ...LIMITS.ws);
  return [min, max];
}

export function budgetFor(area: number, finish: FinishId = "signature") {
  const raw = area * kbNum("cost", "budget", "per_sqm") * FINISHES[finish].m;
  return clamp(Math.round(raw / 100_000) * 100_000, ...LIMITS.budget);
}

export function deriveBrief(W: number, D: number, finish: FinishId = "signature"): Brief {
  const area = W * D;
  const ws = clamp(Math.floor(area / densityOf("B")), ...seatRange());
  const meet = facilityOn("meeting")
    ? clamp(
        Math.min(facilityNum("meeting", "max_count"), Math.max(facilityNum("meeting", "min_count"), Math.ceil(ws / alloc("meeting_mix", "balanced_ratio")))),
        ...LIMITS.meet,
      )
    : 0;
  const cab = triggered("cabin", ws, area) ? clamp(unitsFor("cabin", ws), ...LIMITS.cab) : 0;
  const booth = clamp(unitsFor("booth", ws), ...LIMITS.booth);
  return { W, D, ws, meet, cab, booth, budget: budgetFor(area, finish), density: densitySqftOf("B") };
}
