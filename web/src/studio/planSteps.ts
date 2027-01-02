import type { OptionId } from "./types";

export const OPTION_PLAN_NAMES: Record<OptionId, string> = {
  A: "Efficient",
  B: "Balanced",
  C: "Premium",
};

export type PlanStepId =
  | "brief"
  | "drawing"
  | "convert"
  | "rules"
  | "rooms"
  | "furniture"
  | "guidelines"
  | "facilities"
  | "fitout"
  | "ready"
  | "done";

export type PlanStep = {
  id: PlanStepId;
  title: string;
  detail: string;
  option?: OptionId;
};

export type PlanStepListener = (step: PlanStep) => void;

export type PlanLogItem = PlanStep & { key: string; state: "run" | "done" };

let listener: PlanStepListener | null = null;

export function optionPlanLabel(option: OptionId) {
  return `Option ${option}, ${OPTION_PLAN_NAMES[option]}`;
}

export function reportPlanStep(step: PlanStep) {
  listener?.(step);
}

/** Runs planning with a live listener. Nested jobs restore the previous listener. */
export function withPlanProgress<T>(next: PlanStepListener | null, run: () => T): T {
  const previous = listener;
  listener = next;
  try {
    return run();
  } finally {
    listener = previous;
  }
}

export function briefStep(areaSqft: number, seats: number, density: number, width: number, depth: number): PlanStep {
  return {
    id: "brief",
    title: "Checking the brief",
    detail: `${Math.round(areaSqft).toLocaleString("en-IN")} sq ft, ${seats} people, ${Math.round(density)} sq ft each, on a ${width.toFixed(1)} × ${depth.toFixed(1)} m floor.`,
  };
}

export function drawingStep(name: string, detail: string): PlanStep {
  return { id: "drawing", title: `Reading ${name}`, detail };
}

export function convertStep(detail: string): PlanStep {
  return { id: "convert", title: "Converting the building", detail };
}

export function rulesStep(option: OptionId, seats: number): PlanStep {
  return {
    id: "rules",
    option,
    title: `${optionPlanLabel(option)}: building rules`,
    detail: `Reading fire, access, and room-size rules for ${seats} people before this layout is drawn.`,
  };
}

export function roomsStep(option: OptionId, drawn: boolean, shell: boolean): PlanStep {
  if (shell) {
    return {
      id: "rooms",
      option,
      title: `${optionPlanLabel(option)}: furnishing the building`,
      detail: "Keeping the drawn walls, stairs, lifts, and rooms, then placing desks and shared rooms inside them.",
    };
  }
  if (drawn) {
    return {
      id: "rooms",
      option,
      title: `${optionPlanLabel(option)}: rooms inside the walls`,
      detail: "Placing cabins, meeting rooms, work zones, and circulation inside the drawn outline.",
    };
  }
  return {
    id: "rooms",
    option,
    title: `${optionPlanLabel(option)}: drawing the rooms`,
    detail: "Comparing architect arrangements, then keeping the one that holds the brief with clear circulation.",
  };
}

export function furnitureStep(option: OptionId): PlanStep {
  return {
    id: "furniture",
    option,
    title: `${optionPlanLabel(option)}: desks and furniture`,
    detail: "Seating people, lining desks to walls and columns, and leaving aisle width for walking.",
  };
}

export function guidelinesStep(option: OptionId, retry = false): PlanStep {
  return {
    id: "guidelines",
    option,
    title: `${optionPlanLabel(option)}: ${retry ? "checking the redraw" : "building guidelines"}`,
    detail: retry
      ? "A corridor, exit, or travel distance still needs work, so this option is being redrawn and checked again."
      : "Checking fire exits, corridor width, travel distance, washrooms, and accessible routes.",
  };
}

export function facilitiesStep(option: OptionId): PlanStep {
  return {
    id: "facilities",
    option,
    title: `${optionPlanLabel(option)}: shared facilities`,
    detail: "Adding reception, pantry, washrooms, stores, and other rooms the commercial brief still needs.",
  };
}

export function fitoutStep(option: OptionId): PlanStep {
  return {
    id: "fitout",
    option,
    title: `${optionPlanLabel(option)}: fittings`,
    detail: "Adding lights, switches, chairs, and the other accessories that belong on this layout.",
  };
}

export function readyStep(option: OptionId, seats: number, rooms: number): PlanStep {
  return {
    id: "ready",
    option,
    title: `${optionPlanLabel(option)} is ready`,
    detail: `${seats} workstations and ${rooms} rooms are on this option. The other layouts keep planning.`,
  };
}

export function doneStep(ready: number): PlanStep {
  return {
    id: "done",
    title: ready >= 3 ? "Options A, B, and C are ready" : "Planning finished",
    detail: ready >= 3 ? "You can switch among Efficient, Balanced, and Premium, or generate the next three schemes." : `${ready} option${ready === 1 ? "" : "s"} finished planning.`,
  };
}

export function rememberPlanStep(log: PlanLogItem[], step: PlanStep): PlanLogItem[] {
  const key = `${step.option ?? "floor"}:${step.id}`;
  const lane = step.option ?? "floor";
  const next: PlanLogItem[] = log.map((item): PlanLogItem => {
    if (item.state !== "run") return item;
    if (step.id === "done" || (item.option ?? "floor") === lane || (step.option && !item.option)) return { ...item, state: "done" };
    return item;
  });
  const without = next.filter((item) => item.key !== key);
  const state: PlanLogItem["state"] = step.id === "ready" || step.id === "done" ? "done" : "run";
  const item: PlanLogItem = { ...step, key, state };
  return [...without, item].slice(-14);
}
