/** Existing sanitary fixtures read from a drawing. EWC is a European water closet, which counts as an ordinary WC. */
export type FixtureCounts = { wc: number; ewc: number; basins: number; accessible: number };
export type FixtureKind = keyof FixtureCounts;

export const FIXTURE_KINDS: FixtureKind[] = ["wc", "ewc", "basins", "accessible"];

export const emptyFixtures = (): FixtureCounts => ({ wc: 0, ewc: 0, basins: 0, accessible: 0 });

const ACCESS = "(?:accessible|disabled|differently[\\s-]*abled|physically\\s+(?:challenged|handicapped)|handicap(?:ped)?|divyang(?:jan)?|pwd|special(?:ly)?\\s+abled)";
const TOILET = "(?:e\\.?\\s?w\\.?\\s?c|i\\.?w\\.?c|w\\.?\\s?c|water[\\s-]*closets?|toilets?|washrooms?|restrooms?|loo)";

export const ACCESSIBLE_NAME = new RegExp(`\\b${ACCESS}`, "i");

const PATTERNS: Array<[FixtureKind, string]> = [
  ["accessible", `${ACCESS}(?:'s)?[\\s-]*(?:unisex[\\s-]*)?(?:${TOILET})s?|(?:${TOILET})s?[\\s-]*(?:for[\\s-]*)?(?:the[\\s-]*)?${ACCESS}(?:'s)?`],
  ["ewc", "e\\.?w\\.?c(?:s|'s|\\.)?|european[\\s-]*(?:water[\\s-]*closets?|w\\.?c)\\.?"],
  ["wc", "i\\.?w\\.?c\\.?|w\\.c\\.?|wcs?|water[\\s-]*closets?|commodes?"],
  ["basins", "(?:wash[\\s-]*|hand[\\s-]*|counter[\\s-]*)+basins?|basins?|w\\.?h\\.?b\\.?|w\\.?b\\.?|lavator(?:y|ies)"],
];

const TOKEN = new RegExp(`(?<![a-z])(?:${PATTERNS.map(([, source]) => `(${source})`).join("|")})(?![a-z])`, "gi");

type Token = { kind: FixtureKind; start: number; end: number };
type Reading = { kind: FixtureKind; count: number; index?: number };

function normalise(text: string) {
  return text
    .replace(/×/g, " x ")
    // Drop room dimensions such as 1500 x 1200 or 3.0 x 2.4 m so they are not read as counts.
    .replace(/\d{3,}(?:\.\d+)?\s*(?:mm|m)?\s*x\s*\d{3,}(?:\.\d+)?\s*(?:mm|m)?/gi, " ")
    .replace(/\d+\.\d+\s*m?\s*x\s*\d+(?:\.\d+)?\s*m?|\d+\s*x\s*\d+\.\d+\s*m?|\d+\s*m?\s*x\s*\d+\s*(?:m|ft)\b/gi, " ")
    .replace(/\d+(?:\.\d+)?\s*(?:sq\.?\s*(?:m|ft|mtr)|m2|m²|mm)\b/gi, " ");
}

function tokens(text: string): Token[] {
  return [...text.matchAll(TOKEN)].map((match) => {
    const group = match.slice(1).findIndex((value) => value !== undefined);
    return { kind: PATTERNS[group][0], start: match.index, end: match.index + match[0].length };
  });
}

const BEFORE = /(?<![\d.a-z])(\d{1,3})\s*(?:nos?\.?|numbers?|x)?\s*(?:of\s*)?$/i;
const AFTER_EXPLICIT = /^\s*(?:[x:=(]|nos?\.?\s*[:=-]?|-?\s*(?=\d{1,3}\s*(?:nos?|numbers?)\b))\s*(\d{1,3})(?![\d.])/i;
const AFTER = /^\s*(-)?\s*(\d{1,3})(?![\d.])/i;

function read(source: string): Reading[] {
  const text = normalise(source);
  const found = tokens(text);
  if (!found.length) return [];
  // "2 WC 2 WB" puts counts first; "WC 2 WB 3" puts them after.
  const leadFirst = BEFORE.test(text.slice(0, found[0].start));
  let cursor = 0;
  return found.map((token, i) => {
    const before = text.slice(cursor, token.start);
    const after = text.slice(token.end, found[i + 1]?.start ?? text.length);
    cursor = token.end;
    const explicit = after.match(AFTER_EXPLICIT);
    const lead = before.match(BEFORE);
    const take = (match: RegExpMatchArray) => {
      cursor += match[0].length;
      return Number(match[1]);
    };
    if (explicit && !(leadFirst && lead)) return { kind: token.kind, count: take(explicit) };
    if (lead && (leadFirst || i === 0)) return { kind: token.kind, count: Number(lead[1]) };
    const trail = after.match(AFTER);
    if (trail) {
      const count = Number(trail[2]);
      cursor += trail[0].length;
      // "WC-2" numbers a cubicle. "WB 3 - WC" style lists keep the count.
      if (trail[1] && found.length === 1) return { kind: token.kind, count: 1 };
      if (found.length > 1) return { kind: token.kind, count };
      return { kind: token.kind, count, index: count };
    }
    if (lead) return { kind: token.kind, count: Number(lead[1]) };
    return { kind: token.kind, count: 1 };
  });
}

export function hasFixtures(text: string) {
  return tokens(normalise(text)).length > 0;
}

/** Sums fixtures over labels. Repeated labels such as "WC 1" and "WC 2" number one fixture each. */
export function countFixtures(labels: string[]): FixtureCounts {
  const readings = labels.map(read);
  const indexed = new Map<FixtureKind, Set<number>>();
  const uses = new Map<FixtureKind, number>();
  for (const list of readings) {
    for (const item of list) {
      if (item.index === undefined) continue;
      indexed.set(item.kind, (indexed.get(item.kind) ?? new Set()).add(item.index));
      uses.set(item.kind, (uses.get(item.kind) ?? 0) + 1);
    }
  }
  const total = emptyFixtures();
  for (const item of readings.flat()) {
    const seen = indexed.get(item.kind);
    const numbering = item.index !== undefined && seen!.size > 1 && seen!.size === uses.get(item.kind);
    total[item.kind] += Math.min(200, numbering ? 1 : item.count);
  }
  return total;
}

export const totalFixtures = (counts: FixtureCounts) => FIXTURE_KINDS.reduce((sum, kind) => sum + counts[kind], 0);

/** A short room name that keeps the counts, for example "3 EWC, 2 WB". */
export function fixtureName(counts: FixtureCounts) {
  const label: Record<FixtureKind, string> = { wc: "WC", ewc: "EWC", basins: "WB", accessible: "Accessible WC" };
  const parts = FIXTURE_KINDS.filter((kind) => counts[kind] > 0);
  if (parts.length === 1 && counts[parts[0]] === 1) return parts[0] === "basins" ? "Wash basin" : label[parts[0]];
  return parts.map((kind) => `${counts[kind]} ${label[kind]}`).join(", ");
}

/** Names a CAD block that draws one sanitary fixture. */
export function fixtureForBlock(block: string): string | null {
  const words = block.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_\-.$#\d]+/g, " ").trim();
  const found = read(words);
  if (found.length) return { wc: "WC", ewc: "EWC", basins: "WB", accessible: "Accessible WC" }[found[0].kind];
  if (/\b(toilet|closet|kettle) ?pan\b|\bcloset\b|\btoilet\b/i.test(words) && !/roll|paper|door|cubicle|partition|sign/i.test(words)) return "WC";
  return null;
}
