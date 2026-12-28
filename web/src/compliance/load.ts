import { getComplianceRules } from "@/lib/api";
import { usablePacks } from "./resolve";
import type { RulePack } from "./types";

/** Loads the published rule packs, or null so the studio uses its bundled packs. */
export async function loadCompliancePacks(): Promise<RulePack[] | null> {
  try {
    return usablePacks((await getComplianceRules()).packs);
  } catch {
    return null;
  }
}
