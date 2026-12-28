import { egressMeasures } from "./egress";
import { interiorMeasures } from "./interior";
import type { Measure } from "./types";

export const MEASURES: Record<string, Measure> = {
  ...egressMeasures,
  ...interiorMeasures,
  manual: (_facts, rule) => ({ status: "manual_review", message: rule.summary }),
};

export const MEASURE_IDS: ReadonlySet<string> = new Set(Object.keys(MEASURES));
