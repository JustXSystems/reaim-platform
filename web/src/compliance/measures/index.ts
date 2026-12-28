import { egressMeasures } from "./egress";
import type { Measure } from "./types";

export const MEASURES: Record<string, Measure> = {
  ...egressMeasures,
  manual: (_facts, rule) => ({ status: "manual_review", message: rule.summary }),
};

export const MEASURE_IDS: ReadonlySet<string> = new Set(Object.keys(MEASURES));
