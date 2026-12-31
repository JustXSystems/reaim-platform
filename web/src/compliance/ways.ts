import { solidBox } from "@/studio/geometry";
import type { Entity } from "@/studio/types";
import type { Facts } from "./facts";
import { routesFrom } from "./measures/egress";

export type Target = { id: string; x: number; y: number };

/** Differences in width smaller than this come from the measuring grid. */
export const SLACK = 0.05;

/**
 * The width furniture has to leave free: what the guideline asks for, or what the empty building offers when that is
 * less. Steps of 5 cm keep the grid from telling two equal ways apart.
 */
export function widthGoal(need: number, step: number, empty: number) {
  const [enough, possible] = [need - step, empty - SLACK];
  return possible >= enough - SLACK ? enough : Math.floor(possible * 20) / 20;
}

export const deskTargets = (ents: Entity[]): Target[] => ents.filter((item) => item.k === "desk" || item.k === "bench").map((item) => {
  const box = solidBox(item);
  return { id: item.id, x: box.x + box.w / 2, y: box.y + box.d / 2 };
});

/** How wide the way to each target is, by id. */
export const wayWidths = (facts: Facts, need: number, targets: Target[]) => new Map(routesFrom(facts, need, targets).routes.map((route) => [route.id, route.width]));
