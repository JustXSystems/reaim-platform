export const RULE_STATE_KEY = "vidit-rule-state";
export const RULE_STATE_EVENT = "vidit-rule-state";

/** Pack id to topic flags. A missing topic stays on. */
export type RuleState = Record<string, Record<string, boolean>>;

let cachedRaw: string | null | undefined;
let cached: RuleState = {};
let memory: RuleState | null = null;

function clean(raw: unknown): RuleState {
  if (!raw || typeof raw !== "object") return {};
  const next: RuleState = {};
  for (const [packId, topics] of Object.entries(raw as Record<string, unknown>)) {
    if (!packId || !topics || typeof topics !== "object") continue;
    const pack: Record<string, boolean> = {};
    for (const [topic, on] of Object.entries(topics as Record<string, unknown>)) {
      if (topic && on === false) pack[topic] = false;
    }
    if (Object.keys(pack).length) next[packId] = pack;
  }
  return next;
}

export function readRuleState(): RuleState {
  if (typeof window === "undefined") return memory ?? cached;
  try {
    const raw = window.localStorage.getItem(RULE_STATE_KEY);
    if (raw === cachedRaw) return cached;
    cachedRaw = raw;
    cached = clean(raw ? JSON.parse(raw) : null);
    memory = cached;
    return cached;
  } catch {
    return cached;
  }
}

export function writeRuleState(next: RuleState) {
  const cleaned = clean(next);
  memory = cleaned;
  cached = cleaned;
  if (typeof window === "undefined") {
    cachedRaw = JSON.stringify(cleaned);
    return cleaned;
  }
  const raw = JSON.stringify(cleaned);
  window.localStorage.setItem(RULE_STATE_KEY, raw);
  cachedRaw = raw;
  window.dispatchEvent(new Event(RULE_STATE_EVENT));
  return cleaned;
}

/** Planning workers have no localStorage, so the page sends the saved flags with each job. */
export function activateRuleState(state?: RuleState | null) {
  if (state) {
    memory = clean(state);
    cached = memory;
    cachedRaw = JSON.stringify(memory);
    return cached;
  }
  return readRuleState();
}

export function ruleOn(packId: string, topic: string, state: RuleState = readRuleState()) {
  return state[packId]?.[topic] !== false;
}

export function setRuleOn(packId: string, topic: string, on: boolean) {
  const current = readRuleState();
  const pack = { ...(current[packId] ?? {}) };
  if (on) delete pack[topic];
  else pack[topic] = false;
  const next = { ...current };
  if (Object.keys(pack).length) next[packId] = pack;
  else delete next[packId];
  return writeRuleState(next);
}

export function setPackRules(packId: string, topics: string[], on: boolean) {
  const next = { ...readRuleState() };
  if (on) delete next[packId];
  else next[packId] = Object.fromEntries(topics.map((topic) => [topic, false]));
  return writeRuleState(next);
}

export function resetRuleState() {
  return writeRuleState({});
}

export function disabledRuleCount(state: RuleState = readRuleState()) {
  return Object.values(state).reduce((sum, pack) => sum + Object.keys(pack).length, 0);
}
