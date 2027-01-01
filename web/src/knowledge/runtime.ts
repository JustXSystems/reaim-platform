import defaultsJson from "./defaults.json";
import type { DomainKey, KnowledgeBase, KnowledgeValue, KnowledgeValues } from "./types";

export const KNOWLEDGE_DEFAULTS = defaultsJson as unknown as KnowledgeBase;

export function knowledgeValues(base: KnowledgeBase): KnowledgeValues {
  const values: KnowledgeValues = {};
  for (const domain of base.domains) {
    const entries: KnowledgeValues[string] = {};
    for (const entry of domain.entries) {
      entries[entry.key] = Object.fromEntries(entry.parameters.map((param) => [param.key, param.value]));
    }
    values[domain.key] = entries;
  }
  return values;
}

const DEFAULT_VALUES = knowledgeValues(KNOWLEDGE_DEFAULTS);

export type KnowledgeSnapshot = { revision: number; values: KnowledgeValues };

export function knowledgeSnapshot(base: KnowledgeBase): KnowledgeSnapshot {
  return { revision: base.revision ?? 0, values: knowledgeValues(base) };
}

let active: KnowledgeValues = DEFAULT_VALUES;
let activeRevision = 0;
let activeSource: KnowledgeSnapshot | null | undefined;
const listeners: Array<() => void> = [];

export function onKnowledgeChange(listener: () => void) {
  listeners.push(listener);
}

export function applyKnowledge(snapshot: KnowledgeSnapshot | null | undefined) {
  if (snapshot === activeSource) return;
  activeSource = snapshot;
  const next: KnowledgeValues = {};
  for (const [domain, entries] of Object.entries(DEFAULT_VALUES)) {
    next[domain] = {};
    for (const [entry, params] of Object.entries(entries)) {
      const override = snapshot?.values[domain]?.[entry] ?? {};
      const merged: Record<string, KnowledgeValue> = {};
      for (const [key, fallback] of Object.entries(params)) {
        const value = override[key];
        merged[key] = value !== undefined && typeof value === typeof fallback && Array.isArray(value) === Array.isArray(fallback) ? value : fallback;
      }
      next[domain][entry] = merged;
    }
  }
  active = next;
  activeRevision = snapshot?.revision ?? 0;
  for (const listener of listeners) listener();
}

export function knowledgeRevision() {
  return activeRevision;
}

export function kbEntries(domain: DomainKey) {
  return Object.keys(active[domain]);
}

export function kbHas(domain: DomainKey, entry: string, key?: string) {
  const params = active[domain]?.[entry];
  return Boolean(params && (key === undefined || key in params));
}

function read(domain: DomainKey, entry: string, key: string): KnowledgeValue {
  const value = active[domain]?.[entry]?.[key];
  if (value === undefined) throw new Error(`Unknown knowledge parameter ${domain}/${entry}/${key}`);
  return value;
}

export const kbNum = (domain: DomainKey, entry: string, key: string) => read(domain, entry, key) as number;
export const kbBool = (domain: DomainKey, entry: string, key: string) => read(domain, entry, key) as boolean;
export const kbStr = <T extends string = string>(domain: DomainKey, entry: string, key: string) => read(domain, entry, key) as T;
export const kbList = <T extends string = string>(domain: DomainKey, entry: string, key: string) => read(domain, entry, key) as T[];
export const kbNums = (domain: DomainKey, entry: string, key: string) => read(domain, entry, key) as number[];

export function kbDefault(domain: DomainKey, entry: string, key: string) {
  return DEFAULT_VALUES[domain][entry][key];
}

export function kbChanged(domain: DomainKey, entry: string, key: string) {
  if (!kbHas(domain, entry, key) || DEFAULT_VALUES[domain]?.[entry]?.[key] === undefined) return false;
  return JSON.stringify(read(domain, entry, key)) !== JSON.stringify(DEFAULT_VALUES[domain][entry][key]);
}
