import type { Part } from "./catalog";

export type FitoutGroup =
  | "work"
  | "meet"
  | "lounge"
  | "pantry"
  | "storage"
  | "support"
  | "fitout"
  | "desk"
  | "av"
  | "itav"
  | "elec"
  | "light"
  | "hvac"
  | "safety"
  | "security"
  | "signage"
  | "decor"
  | "hygiene"
  | "wash";

/**
 * Where an item is fixed. Items with a mount take no floor area of their own:
 * they rest on furniture, tuck beneath it, lie flat, or hang on a wall or ceiling.
 */
export type Mount = "surface" | "under" | "mat" | "wall" | "ceiling" | "opening";

/** Items already priced in another BOQ rate, or bought by the occupier. */
export type Cover = "light" | "hvac" | "elec" | "fire" | "door" | "paint" | "ceil" | "occupier" | "shell";

export type FitoutSpec = {
  n: string;
  w: number;
  d: number;
  rate?: number;
  meet?: number;
  g: FitoutGroup;
  solid: [number, number, number, number];
  p: Part[];
  mount?: Mount;
  /** Library icon shown in the catalog. */
  icon?: string;
  tag?: string;
  cover?: Cover;
  /** Plan layer that can be hidden. */
  layer?: "kit" | "service";
  /** Clear space in front, in metres. */
  front?: number;
  /** Length can be resized. */
  stretch?: boolean;
};

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const B = (m: string, x: number, y: number, z: number, w: number, d: number, h: number): Part => ["b", m, r3(x), r3(y), r3(z), r3(w), r3(d), r3(h)];
const C = (m: string, x: number, y: number, z: number, s: number, h: number): Part => ["c", m, r3(x), r3(y), r3(z), r3(s), r3(s), r3(h)];
const S = (m: string, x: number, y: number, z: number, w: number, d: number, h: number): Part => ["s", m, r3(x), r3(y), r3(z), r3(w), r3(d), r3(h)];
const H = (p: Part): Part => [p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], 1];
const row = (n: number, span: number) => Array.from({ length: n }, (_, i) => r3(-span / 2 + (span * (i + 0.5)) / n));

// Face toward -y at q=0, toward +y at q=2, +x at q=1, -x at q=3.
function seat(x: number, y: number, q = 0, m = "fab", high = 0.92): Part[] {
  const parts = [
    B(m, 0, 0, 0.42, 0.46, 0.44, 0.08),
    B(m, 0, 0.21, 0.5, 0.44, 0.06, high - 0.5),
    H(B("dark", 0, 0, 0, 0.06, 0.06, 0.42)),
    H(C("dark", 0, 0, 0, 0.46, 0.04)),
  ];
  return parts.map((p) => {
    const [a, b] = [[p[2], p[3]], [-p[3], p[2]], [-p[2], -p[3]], [p[3], -p[2]]][q];
    return [p[0], p[1], r3(x + a), r3(y + b), p[4], q & 1 ? p[6] : p[5], q & 1 ? p[5] : p[6], p[7], ...(p[8] ? [1] : [])] as Part;
  });
}

function stoolAt(x: number, y: number, m = "seat"): Part[] {
  return [C(m, x, y, 0.68, 0.36, 0.08), H(C("dark", x, y, 0, 0.05, 0.68))];
}

function table(w: number, d: number, h = 0.75, m = "wood", x = 0, y = 0): Part[] {
  return [B(m, x, y, h - 0.04, w, d, 0.04), H(B("dark", x - w * 0.4, y, 0, 0.06, d * 0.75, h - 0.04)), H(B("dark", x + w * 0.4, y, 0, 0.06, d * 0.75, h - 0.04))];
}

function cabinet(w: number, d: number, h: number, m = "white", top = m, doors = 0): Part[] {
  const out = [B(m, 0, 0, 0, w, d, h - 0.03), B(top, 0, 0, h - 0.03, w, d, 0.03), B("dark", 0, d / 2 - 0.03, h, w * 0.92, 0.025, 0.005)];
  for (let i = 1; i < doors; i += 1) {
    const x = -w / 2 + (w * i) / doors;
    out.push(B("dark", x, 0, h, 0.012, d * 0.96, 0.006));
  }
  for (const x of row(Math.max(1, doors), w)) out.push(H(B("metal", x, d / 2, h * 0.55, 0.1, 0.02, 0.03)));
  return out;
}

function shelves(w: number, d: number, h: number, n: number, m = "wood"): Part[] {
  const out = [B(m, 0, 0, h - 0.03, w, d, 0.03), B("dark", 0, 0, h, w * 0.9, d * 0.7, 0.005)];
  out.push(B(m, 0, -d * 0.15, h + 0.002, w * 0.84, d * 0.3, 0.004));
  out.push(H(B(m, -w / 2 + 0.02, 0, 0, 0.04, d, h)), H(B(m, w / 2 - 0.02, 0, 0, 0.04, d, h)));
  for (let i = 0; i < n; i += 1) out.push(H(B(m, 0, 0, 0.08 + (i * (h - 0.1)) / n, w, d, 0.03)));
  return out;
}

// ---- floor furniture ----------------------------------------------------
type Extra = Partial<FitoutSpec>;

function floor(g: FitoutGroup, n: string, w: number, d: number, rate: number, p: Part[], o: Extra = {}): FitoutSpec {
  return { n, w, d, ...(rate ? { rate } : {}), g, solid: [0, 0, w, d], p, front: 0.6, ...o };
}

function workDesk(n: string, tw: number, td: number, rate: number, seats: number, tag: string, h = 0.75): FitoutSpec {
  const d = td + 0.8;
  const y = -d / 2 + td / 2;
  return floor("work", n, tw, r3(d), rate, [
    ...table(tw - 0.04, td - 0.02, h, "wood", 0, y),
    B("fab", 0, -d / 2 + 0.015, h - 0.05, tw - 0.04, 0.03, 0.42),
    ...row(seats, tw).flatMap((x) => seat(x, y + td / 2 + 0.37, 0, "seat")),
  ], { solid: [0, r3(y), r3(tw - 0.06), r3(td)], front: 0.5, tag });
}

function meetTable(n: string, tw: number, td: number, per: number, ends: boolean, rate: number, tag: string, m = "wood"): FitoutSpec {
  const w = r3(tw + (ends ? 0.7 : 0.1));
  const d = r3(td + 1.2);
  const chairs = row(per, tw - 0.2).flatMap((x) => [...seat(x, td / 2 + 0.32, 0), ...seat(x, -td / 2 - 0.32, 2)]);
  if (ends) chairs.push(...seat(tw / 2 + 0.1, 0, 3), ...seat(-tw / 2 - 0.1, 0, 1));
  return floor("meet", n, w, d, rate, [...table(tw, td, 0.75, m), ...chairs], { meet: per * 2 + (ends ? 2 : 0), solid: [0, 0, tw, td], front: 0.3, tag: `conference ${tag}` });
}

function softSeat(n: string, w: number, d: number, rate: number, m: string, count: number, tag: string, back = 0.8): FitoutSpec {
  return floor("lounge", n, w, d, rate, [
    B(m, 0, 0, 0.1, w, d, 0.32),
    ...row(count, w - 0.2).map((x) => B("rug2", x, -0.06, 0.42, (w - 0.2) / count - 0.04, d - 0.3, 0.02)),
    B(m, 0, d / 2 - 0.09, 0.4, w, 0.18, back - 0.4),
  ], { front: 0.4, tag: `seating sofa ${tag}` });
}

// ---- mounted items ------------------------------------------------------
const ACC = { layer: "kit" as const };

function on(g: FitoutGroup, n: string, w: number, d: number, rate: number, icon: string, p: Part[], o: Extra = {}): FitoutSpec {
  return { n, w: r3(Math.max(0.05, w)), d: r3(Math.max(0.05, d)), ...(rate ? { rate } : {}), g, solid: [0, 0, w, d], p, mount: "surface", icon, ...ACC, ...o };
}
// Simple boxy or round tabletop objects.
const boxOn = (g: FitoutGroup, n: string, w: number, d: number, h: number, rate: number, icon: string, m: string, top: string, o: Extra = {}) =>
  on(g, n, w, d, rate, icon, [B(m, 0, 0, 0, w, d, h), B(top, 0, 0, h, w * 0.66, d * 0.6, Math.min(0.006, h / 2))], o);
const roundOn = (g: FitoutGroup, n: string, s: number, h: number, rate: number, icon: string, m: string, top: string, o: Extra = {}) =>
  on(g, n, s, s, rate, icon, [C(m, 0, 0, 0, s, h), C(top, 0, 0, h, s * 0.7, 0.005)], o);

function under(g: FitoutGroup, n: string, w: number, d: number, rate: number, icon: string, p: Part[], o: Extra = {}): FitoutSpec {
  return { ...on(g, n, w, d, rate, icon, p), mount: "under", ...o };
}

function mat(g: FitoutGroup, n: string, w: number, d: number, rate: number, icon: string, a: string, b: string, o: Extra = {}): FitoutSpec {
  return { ...on(g, n, w, d, rate, icon, [B(a, 0, 0, 0.002, w, d, 0.01), B(b, 0, 0, 0.012, w - 0.16, d - 0.16, 0.004)]), mount: "mat", ...o };
}

/** A wall-mounted panel whose face looks toward +y. */
function wall(g: FitoutGroup, n: string, w: number, d: number, h: number, z: number, rate: number, icon: string, m: string, face: string, o: Extra = {}): FitoutSpec {
  const dd = Math.max(0.05, d);
  return {
    ...on(g, n, Math.max(w, 0.06), dd, rate, icon, [B(m, 0, 0, z, w, dd, h), B(face, 0, dd * 0.2, z + h * 0.1, w * 0.84, dd * 0.7, h * 0.8)]),
    mount: "wall",
    ...o,
  };
}

function device(g: FitoutGroup, n: string, rate: number, icon: string, m: string, z = 1.2, o: Extra = {}, s: [number, number, number] = [0.12, 0.05, 0.12]): FitoutSpec {
  return wall(g, n, s[0], s[1], s[2], z, rate, icon, "dark", m, { layer: "service", ...o });
}

function ceil(g: FitoutGroup, n: string, w: number, d: number, rate: number, icon: string, p: Part[], o: Extra = {}): FitoutSpec {
  return { ...on(g, n, w, d, rate, icon, p), mount: "ceiling", layer: "service", ...o };
}
const disc = (s: number, m: string, inner: string, h = 0.05): Part[] => [C(m, 0, 0, 2.8 - h, s, h), C(inner, 0, 0, 2.8 - h - 0.008, s * 0.55, 0.01)];
const tile = (w: number, d: number, m: string, inner: string, h = 0.04): Part[] => [B(m, 0, 0, 2.8 - h, w, d, h), B(inner, 0, 0, 2.8 - h - 0.008, w * 0.84, d * 0.7, 0.01)];

function door(n: string, w: number, rate: number, icon: string, m: string, o: Extra = {}): FitoutSpec {
  return { ...on("fitout", n, w, 0.12, rate, icon, [B("dark", -w / 2, 0, 0, 0.05, 0.12, 2.1), B("dark", w / 2, 0, 0, 0.05, 0.12, 2.1), B(m, 0, 0, 0, w - 0.06, 0.05, 2.1), H(B("metal", w / 2 - 0.12, 0.04, 1, 0.12, 0.04, 0.03))]), mount: "opening", layer: undefined, ...o };
}

export const FITOUT = {
  // Work
  desk12: workDesk("Compact workstation 1200", 1.2, 0.6, 27000, 1, "small desk"),
  desk16: floor("work", "Manager desk", 1.6, 2.1, 54000, [...table(1.56, 0.75, 0.75, "dwood", 0, -0.15), ...seat(0, -0.82, 2, "seat", 1.1), ...seat(0, 0.75, 0)], { solid: [0, -0.15, 1.56, 0.75], tag: "cabin office table", front: 0.3 }),
  ldesk: floor("work", "L-shaped desk", 1.8, 1.8, 46000, [...table(1.8, 0.7, 0.75, "wood", 0, -0.55), ...table(0.55, 1.1, 0.75, "wood", 0.625, 0.35), ...seat(-0.2, 0.15, 0, "seat")], { solid: [0, -0.55, 1.8, 0.7], front: 0.3, tag: "corner desk" }),
  sitstand: workDesk("Sit-stand desk", 1.4, 0.7, 52000, 1, "height adjustable standing ergonomic", 1.0),
  hotdesk: workDesk("Hot desk, 2 seats", 2.4, 0.6, 38000, 2, "touchdown shared agile"),
  bench6: workDesk("Bench desk, 6 seats", 7.8, 0.65, 165000, 6, "linear cluster"),
  cluster4: floor("work", "Cluster pod, 4 seats", 2.8, 2.9, 122000, [...table(2.8, 1.36, 0.75), B("fab", 0, 0, 0.75, 2.76, 0.04, 0.38), B("fab", 0, 0, 0.75, 0.03, 1.3, 0.3), ...[-0.7, 0.7].flatMap((x) => [...seat(x, 1.15, 0, "seat"), ...seat(x, -1.15, 2, "seat")])], { solid: [0, 0, 2.8, 1.36], front: 0.4, tag: "facing back to back workstation" }),
  touchdown: floor("work", "Touchdown counter", 2.4, 1.1, 34000, [...table(2.4, 0.5, 1.05, "white", 0, -0.3), ...[-0.8, 0, 0.8].flatMap((x) => stoolAt(x, 0.3))], { solid: [0, -0.3, 2.4, 0.5], front: 0.4, tag: "perch bar standing" }),
  execchair: floor("work", "Executive chair", 0.7, 0.7, 24000, [...seat(0, 0, 0, "dark", 1.25), B("dwood", -0.29, 0, 0.65, 0.07, 0.36, 0.04), B("dwood", 0.29, 0, 0.65, 0.07, 0.36, 0.04)], { front: 0.3, solid: [0, 0, 0.55, 0.55], tag: "high back manager" }),
  visitor: floor("work", "Visitor chair", 0.58, 0.58, 6800, [...seat(0, 0, 0, "blue", 0.85), B("metal", -0.26, 0.02, 0.6, 0.04, 0.4, 0.03), B("metal", 0.26, 0.02, 0.6, 0.04, 0.4, 0.03)], { front: 0.3, solid: [0, 0, 0.5, 0.5], tag: "guest cantilever" }),
  pedestal: under("storage", "Mobile pedestal", 0.4, 0.5, 7500, "drawers", [B("white", 0, 0, 0.04, 0.4, 0.5, 0.58), B("metal", 0, 0.22, 0.62, 0.3, 0.03, 0.005), H(B("dark", 0, 0.25, 0.45, 0.14, 0.02, 0.02))], { tag: "drawer unit under desk" }),
  footrest: under("desk", "Footrest", 0.44, 0.32, 1800, "footrest", [B("dark", 0, 0, 0, 0.44, 0.32, 0.08), B("seat", 0, 0.04, 0.08, 0.38, 0.18, 0.02)], { tag: "ergonomic" }),
  deskscreen: on("work", "Desk privacy screen", 1.3, 0.05, 4200, "screenpanel", [B("fab", 0, 0, 0, 1.3, 0.04, 0.4)], { tag: "divider pinboard acoustic" }),
  overheadstore: wall("storage", "Overhead cabinet", 1.4, 0.35, 0.4, 1.5, 12000, "cabinet", "white", "wood", { tag: "hutch wall storage" }),

  // Meet
  meet2: meetTable("One-to-one table", 0.9, 0.6, 1, false, 26000, "two person interview"),
  meet6: meetTable("Meeting table, 6 seats", 1.9, 1.0, 3, false, 118000, "six"),
  meet12: meetTable("Boardroom table, 12 seats", 4.2, 1.3, 5, true, 285000, "twelve walnut", "dwood"),
  traintable: floor("meet", "Training table", 1.5, 1.2, 24000, [...table(1.5, 0.55, 0.75, "wood", 0, -0.3), ...seat(-0.38, 0.32), ...seat(0.38, 0.32)], { meet: 2, solid: [0, -0.3, 1.5, 0.55], front: 0.3, tag: "classroom seminar flip top" }),
  meetpod: floor("meet", "Meeting pod, 4 seats", 2.3, 1.8, 480000, [B("fab", 0, 0.85, 0, 2.3, 0.1, 2.2), B("fab", -1.1, 0, 0, 0.1, 1.8, 2.2), B("fab", 1.1, 0, 0, 0.1, 1.8, 2.2), B("glass", 0, -0.88, 0, 2.1, 0.03, 2.1), B("amb", -0.78, 0, 0, 0.5, 1.4, 0.45), B("amb", 0.78, 0, 0, 0.5, 1.4, 0.45), ...table(0.8, 1.1), H(B("dark", 0, 0, 2.2, 2.3, 1.8, 0.08))], { meet: 4, front: 0.8, tag: "acoustic booth cabin" }),
  boothseat: floor("meet", "High-back booth seating", 2.2, 1.5, 135000, [B("fab", -1.05, 0, 0, 0.1, 1.5, 1.4), B("fab", 1.05, 0, 0, 0.1, 1.5, 1.4), B("fab", 0, 0.7, 0, 2.2, 0.1, 1.4), B("seat", -0.75, -0.05, 0, 0.5, 1.35, 0.45), B("seat", 0.75, -0.05, 0, 0.5, 1.35, 0.45), ...table(0.7, 1.0, 0.75, "wood", 0, 0.1)], { meet: 4, front: 0.6, tag: "banquette alcove" }),
  lectern: floor("meet", "Lectern", 0.6, 0.5, 16000, [B("dwood", 0, 0, 0, 0.5, 0.4, 1.05), B("wood", 0, 0, 1.05, 0.6, 0.5, 0.05)], { icon: "lectern", tag: "podium speaker" }),
  flipchart: floor("meet", "Flip chart easel", 0.7, 0.5, 4500, [B("white", 0, 0, 0.9, 0.68, 0.06, 0.95), B("dark", -0.3, 0, 0, 0.03, 0.5, 0.9), B("dark", 0.3, 0, 0, 0.03, 0.5, 0.9)], { icon: "flipchart", tag: "presentation" }),
  mobileboard: floor("meet", "Mobile whiteboard", 1.5, 0.5, 16000, [B("white", 0, 0, 0.8, 1.44, 0.06, 1), B("dark", -0.72, 0, 0.05, 0.04, 0.5, 1.75), B("dark", 0.72, 0, 0.05, 0.04, 0.5, 1.75)], { icon: "whiteboard", front: 0.8, tag: "marker board" }),
  glassboard: wall("meet", "Glass writing board", 1.5, 0.05, 1.0, 0.85, 14000, "whiteboard", "glass", "white", { tag: "writable marker whiteboard" }),
  pinboard: wall("meet", "Notice pinboard", 1.2, 0.05, 0.9, 1.0, 5500, "pinboard", "dark", "pot", { tag: "soft board cork" }),
  markers: boxOn("meet", "Markers and eraser", 0.22, 0.08, 0.04, 350, "marker", "blue", "white", { tag: "duster stationery" }),
  notepad: boxOn("meet", "Meeting notepad", 0.18, 0.24, 0.01, 80, "notepad", "paper", "white", { tag: "paper writing pad" }),

  // Lounge
  sofa2: softSeat("Two-seat sofa", 1.5, 0.85, 42000, "fab", 2, "love seat"),
  sofal: floor("lounge", "L-shaped sofa", 2.6, 1.9, 98000, [B("fab", 0, 0.5, 0.1, 2.6, 0.9, 0.32), B("fab", 0.85, -0.45, 0.1, 0.9, 1.0, 0.32), B("fab", 0, 0.86, 0.4, 2.6, 0.18, 0.4), B("fab", 1.21, 0, 0.4, 0.18, 1.9, 0.4)], { solid: [0, 0.5, 2.6, 0.9], front: 0.3, tag: "sectional corner seating" }),
  benchseat: floor("lounge", "Waiting bench", 1.8, 0.55, 22000, [B("amb", 0, 0, 0.3, 1.8, 0.55, 0.14), H(B("dark", 0, 0, 0, 1.5, 0.4, 0.3)), ...[-0.3, 0.3].map((x) => B("dwood", x, 0, 0.44, 0.015, 0.5, 0.004))], { front: 0.5, tag: "seating lounge" }),
  pouf: floor("lounge", "Ottoman pouf", 0.55, 0.55, 6500, [C("fab", 0, 0, 0, 0.55, 0.42), C("rug2", 0, 0, 0.42, 0.36, 0.01)], { solid: [0, 0, 0.48, 0.48], front: 0.2, tag: "stool foot" }),
  beanbag: floor("lounge", "Bean bag", 0.9, 0.9, 5500, [S("blue", 0, 0, 0, 0.9, 0.9, 0.7), S("glass", 0, 0.15, 0.45, 0.5, 0.45, 0.35)], { solid: [0, 0, 0.75, 0.75], front: 0.2, tag: "casual seating" }),
  sidetable: floor("lounge", "Side table", 0.5, 0.5, 7500, [C("wood", 0, 0, 0.52, 0.5, 0.03), H(C("dark", 0, 0, 0, 0.06, 0.52))], { solid: [0, 0, 0.42, 0.42], front: 0.1, tag: "end lamp" }),
  roundcoffee: floor("lounge", "Round coffee table", 0.9, 0.9, 16000, [C("white", 0, 0, 0.38, 0.9, 0.04), H(C("dwood", 0, 0, 0, 0.4, 0.38))], { solid: [0, 0, 0.76, 0.76], front: 0.3, tag: "centre" }),
  magrack: floor("lounge", "Magazine rack", 0.5, 0.35, 5500, [B("dark", 0, 0, 0, 0.5, 0.35, 1.2), B("red", -0.1, 0.03, 0.6, 0.22, 0.2, 0.65), B("blue", 0.12, 0.03, 0.5, 0.2, 0.2, 0.3)], { icon: "magazines", front: 0.5, tag: "brochure display stand" }),
  foosball: floor("lounge", "Foosball table", 1.6, 1.3, 32000, [...table(1.4, 0.75, 0.9, "dwood"), B("green", 0, 0, 0.9, 1.24, 0.62, 0.01), ...row(6, 1.2).map((x) => B("metal", x, 0, 0.92, 0.02, 1.3, 0.02))], { solid: [0, 0, 1.4, 0.75], front: 0.8, tag: "recreation game" }),
  tabletennis: floor("lounge", "Table tennis table", 2.74, 1.6, 38000, [...table(2.74, 1.52, 0.76, "blue"), B("white", 0, 0, 0.76, 2.7, 0.015, 0.005), B("dark", 0, 0, 0.76, 0.03, 1.7, 0.15)], { front: 1.5, tag: "ping pong recreation game" }),
  recepsmall: floor("lounge", "Compact reception desk", 1.8, 1.3, 110000, [B("white", 0, 0.3, 0, 1.8, 0.6, 1.05), B("amb", 0, 0.6, 0.3, 1.6, 0.03, 0.5), ...seat(0, -0.4, 2, "seat")], { solid: [0, 0.3, 1.8, 0.6], front: 0.9, tag: "front desk small" }),
  cushion: on("decor", "Scatter cushion", 0.42, 0.16, 900, "cushion", [B("amb", 0, 0, 0, 0.42, 0.16, 0.34), B("gold", 0, 0, 0.34, 0.3, 0.08, 0.01)], { tag: "pillow throw" }),

  // Pantry
  minifridge: floor("pantry", "Mini fridge", 0.55, 0.55, 18000, cabinet(0.55, 0.55, 0.85, "white", "white"), { icon: "minifridge", tag: "refrigerator under counter bar" }),
  vending: floor("pantry", "Vending machine", 1.0, 0.85, 185000, [B("red", 0, 0, 0, 1, 0.85, 1.85), B("glass", -0.1, 0.4, 0.5, 0.65, 0.08, 1.2), B("dark", 0.36, 0.42, 1.1, 0.16, 0.05, 0.4)], { icon: "vending", front: 0.9, tag: "snack machine" }),
  dishwasher: floor("pantry", "Dishwasher", 0.6, 0.6, 45000, cabinet(0.6, 0.6, 0.85, "metal", "metal"), { icon: "dishwasher", front: 0.9, tag: "kitchen" }),
  dining4: floor("pantry", "Dining table, 4 seats", 1.4, 1.9, 42000, [...table(1.3, 0.8), ...[-0.33, 0.33].flatMap((x) => [...seat(x, 0.7, 0, "amb"), ...seat(x, -0.7, 2, "amb")])], { solid: [0, 0, 1.3, 0.8], front: 0.3, tag: "cafeteria canteen" }),
  canteen: floor("pantry", "Community table", 3.0, 2.2, 88000, [...table(3, 1.0), ...row(4, 3).flatMap((x) => [...seat(x, 0.82, 0, "amb"), ...seat(x, -0.82, 2, "amb")])], { solid: [0, 0, 3, 1.0], front: 0.3, tag: "cafeteria canteen shared dining" }),
  banquette: floor("pantry", "Banquette seating", 2.2, 0.6, 38000, [B("dwood", 0, 0, 0, 2.2, 0.6, 0.35), B("fab", 0, -0.06, 0.35, 2.16, 0.46, 0.1), B("dwood", 0, 0.24, 0.35, 2.2, 0.12, 0.65)], { front: 0.4, tag: "fixed booth bench" }),
  coffeemachine: on("pantry", "Coffee machine", 0.4, 0.42, 42000, "coffeemachine", [B("dark", 0, 0, 0, 0.4, 0.42, 0.48), B("metal", 0, 0.04, 0.48, 0.3, 0.26, 0.02), C("white", 0, 0.22, 0.05, 0.09, 0.1)], { tag: "espresso beverage" }),
  microwave: on("pantry", "Microwave oven", 0.5, 0.38, 12000, "microwave", [B("metal", 0, 0, 0, 0.5, 0.38, 0.3), B("scr", -0.05, 0.19, 0.05, 0.32, 0.02, 0.2), B("dark", 0.15, 0, 0.3, 0.1, 0.3, 0.005)], { tag: "oven kitchen" }),
  kettle: on("pantry", "Electric kettle", 0.2, 0.16, 2200, "kettle", [C("metal", 0, 0, 0, 0.16, 0.24), C("dark", 0, 0, 0.24, 0.1, 0.02), B("dark", 0.1, 0, 0.06, 0.03, 0.04, 0.14)], { tag: "tea" }),
  toaster: boxOn("pantry", "Toaster", 0.3, 0.17, 0.2, 3000, "toaster", "metal", "dark", { tag: "sandwich grill" }),
  induction: on("pantry", "Induction cooktop", 0.34, 0.36, 4500, "cooktop", [B("scr", 0, 0, 0, 0.34, 0.36, 0.06), C("red", 0, 0, 0.06, 0.2, 0.005)], { tag: "hob stove" }),
  sink: on("pantry", "Pantry sink", 0.6, 0.45, 9500, "sink", [B("metal", 0, 0, 0, 0.6, 0.45, 0.012), B("rug", -0.04, 0, 0.012, 0.44, 0.34, 0.004)], { tag: "kitchen wash" }),
  tap: on("pantry", "Mixer tap", 0.08, 0.18, 4500, "tap", [C("metal", 0, -0.06, 0, 0.05, 0.3), B("metal", 0, 0.01, 0.27, 0.03, 0.16, 0.03)], { tag: "faucet" }),
  purifier: wall("pantry", "Water purifier", 0.4, 0.26, 0.5, 1.2, 16000, "purifier", "white", "glass", { tag: "ro filter" }),
  cuprack: on("pantry", "Cup and crockery set", 0.5, 0.16, 3500, "cups", [B("wood", 0, 0, 0, 0.5, 0.16, 0.015), ...row(4, 0.48).map((x, i) => C(i % 2 ? "white" : "red", x, 0, 0.015, 0.08, 0.1))], { tag: "mugs tray tea station" }),
  canisters: on("pantry", "Storage canisters", 0.6, 0.15, 2400, "jars", row(4, 0.6).flatMap((x, i) => [C(["paper", "amb", "leaf", "paper"][i], x, 0, 0, 0.12, 0.18), C("dwood", x, 0, 0.18, 0.124, 0.03)]), { tag: "jars containers tea sugar" }),
  pantryshelf: wall("storage", "Open wall shelf", 1.8, 0.26, 0.04, 1.55, 4500, "shelf", "wood", "wood", { p: [B("wood", 0, 0, 1.55, 1.8, 0.26, 0.04)], tag: "floating ledge" }),
  dishrack: on("pantry", "Dish drying rack", 0.42, 0.32, 1800, "cups", [B("metal", 0, 0, 0, 0.42, 0.32, 0.03), ...row(4, 0.3).map((x) => B("white", x, 0, 0.03, 0.015, 0.24, 0.22))], { tag: "plates drainer" }),
  napkins: boxOn("pantry", "Napkin holder", 0.16, 0.1, 0.12, 400, "tissue", "dwood", "white", { tag: "tissue" }),
  jug: on("pantry", "Water jug and glasses", 0.36, 0.24, 1600, "jug", [B("dwood", 0, 0, 0, 0.36, 0.24, 0.015), C("glass", -0.08, 0, 0.015, 0.13, 0.24), C("white", 0.08, -0.05, 0.015, 0.07, 0.12), C("white", 0.08, 0.05, 0.015, 0.07, 0.12)], { tag: "carafe tray boardroom" }),
  mug: on("desk", "Coffee mug", 0.11, 0.09, 250, "mug", [C("red", 0, 0, 0, 0.085, 0.1), C("dwood", 0, 0, 0.098, 0.066, 0.006), B("red", 0.05, 0, 0.03, 0.02, 0.015, 0.05)], { tag: "cup tea" }),
  plate: roundOn("pantry", "Dinner plate", 0.25, 0.015, 250, "plate", "white", "metal", { tag: "crockery" }),
  snackbowl: on("pantry", "Fruit bowl", 0.28, 0.28, 900, "bowl", [C("wood", 0, 0, 0, 0.28, 0.07), S("amb", -0.05, 0, 0.05, 0.1, 0.1, 0.1), S("red", 0.05, -0.03, 0.05, 0.1, 0.1, 0.1), S("leaf", 0.02, 0.06, 0.05, 0.1, 0.1, 0.1)], { tag: "snacks" }),

  // Storage
  tallcab: floor("storage", "Tall storage cabinet", 0.9, 0.45, 22000, cabinet(0.9, 0.45, 2.0, "white", "white", 2), { icon: "cabinet", front: 0.8, tag: "cupboard almirah wardrobe" }),
  bookshelf: floor("storage", "Bookshelf", 1.0, 0.35, 18000, shelves(1, 0.35, 1.9, 5), { icon: "bookshelf", tag: "bookcase library" }),
  racking: floor("storage", "Slotted angle rack", 1.2, 0.5, 9000, shelves(1.2, 0.5, 2.1, 5, "metal"), { icon: "racking", front: 0.8, tag: "shelving store" }),
  compactor: floor("storage", "Mobile compactor", 2.4, 1.8, 145000, [0, 1, 2, 3].flatMap((i) => cabinet(2.4, 0.44, 2.2, "metal", "white").map((p) => [p[0], p[1], p[2], r3(p[3] - 0.66 + i * 0.44), ...p.slice(4)] as Part)), { front: 0.9, tag: "archive records" }),
  safe: floor("storage", "Security safe", 0.6, 0.6, 55000, cabinet(0.6, 0.6, 1.0, "dark", "seat"), { icon: "safe", tag: "vault locker" }),
  keybox: wall("storage", "Key cabinet", 0.3, 0.08, 0.4, 1.3, 3500, "key", "metal", "dark", { tag: "keys" }),
  mailslots: wall("support", "Mail pigeonholes", 1.0, 0.3, 0.6, 1.1, 9000, "pigeonhole", "wood", "paper", { tag: "post courier slots" }),
  boxes: boxOn("storage", "Archive box", 0.42, 0.32, 0.28, 450, "box", "pot", "paper", { tag: "carton storage supplies" }),
  binders: on("desk", "Binder files", 0.5, 0.28, 1500, "binders", row(7, 0.5).map((x, i) => B(["red", "blue", "amb", "paper", "leaf"][i % 5], x, 0, 0, 0.06, 0.28, 0.3 + (i % 3) * 0.01)), { tag: "folders records" }),

  // Support
  deskprinter: boxOn("support", "Desktop printer", 0.42, 0.36, 0.22, 18000, "printer", "white", "dark", { tag: "laser print" }),
  scanner: boxOn("support", "Document scanner", 0.4, 0.3, 0.12, 0, "scanner", "white", "metal", { cover: "occupier", tag: "scan" }),
  shredder: under("support", "Paper shredder", 0.38, 0.28, 14000, "shredder", [B("dark", 0, 0, 0, 0.38, 0.28, 0.58), B("metal", 0, 0, 0.58, 0.3, 0.03, 0.005)], { tag: "destroy" }),
  plotter: floor("support", "Large-format plotter", 1.5, 0.7, 165000, [...table(1.3, 0.5, 0.8, "dark"), B("white", 0, 0, 0.85, 1.5, 0.55, 0.3), B("paper", 0, 0.2, 1.15, 1.0, 0.25, 0.005)], { icon: "plotter", front: 0.9, tag: "printer cad" }),
  paperream: boxOn("support", "Paper reams", 0.3, 0.22, 0.15, 900, "paper", "paper", "blue", { tag: "stationery supplies" }),
  umbrella: under("support", "Umbrella stand", 0.25, 0.25, 2200, "umbrella", [C("dark", 0, 0, 0, 0.24, 0.55), C("red", -0.04, 0, 0.5, 0.08, 0.35), C("blue", 0.05, 0.03, 0.5, 0.07, 0.3)], { tag: "rain" }),
  coathooks: wall("support", "Wall coat hooks", 0.8, 0.08, 0.1, 1.6, 1500, "hooks", "wood", "dark", { tag: "hanger" }),
  bagrack: floor("support", "Bag and shoe rack", 0.9, 0.35, 8500, shelves(0.9, 0.35, 0.9, 3, "dwood"), { icon: "racking", front: 0.5, tag: "luggage" }),
  daybed: floor("support", "Wellness daybed", 2.0, 0.9, 32000, [B("white", 0, 0, 0, 2, 0.9, 0.5), B("glass", 0.25, 0, 0.5, 1.4, 0.88, 0.03), B("paper", -0.72, 0, 0.5, 0.4, 0.6, 0.1)], { front: 0.8, tag: "medical rest sick creche mothers" }),
  cot: floor("support", "Creche cot", 1.3, 0.7, 18000, [B("wood", 0, 0, 0.3, 1.3, 0.7, 0.6), B("white", 0, 0, 0.9, 1.2, 0.6, 0.01)], { front: 0.6, tag: "crib childcare nursery" }),

  // Desk accessories
  monitor: on("desk", "Desktop monitor", 0.6, 0.18, 0, "monitor", [B("dark", 0, 0, 0, 0.22, 0.16, 0.015), B("dark", 0, -0.03, 0.015, 0.05, 0.04, 0.14), B("scr", 0, 0, 0.13, 0.6, 0.05, 0.35)], { cover: "occupier", tag: "screen display computer" }),
  dualmonitor: on("desk", "Dual monitors on arm", 1.1, 0.18, 0, "dualmonitor", [C("dark", 0, -0.05, 0, 0.05, 0.35), B("scr", -0.28, 0, 0.15, 0.54, 0.05, 0.32), B("scr", 0.28, 0, 0.15, 0.54, 0.05, 0.32)], { cover: "occupier", tag: "screen display" }),
  monitorriser: boxOn("desk", "Monitor riser", 0.55, 0.22, 0.08, 1800, "riser", "dwood", "wood", { tag: "stand" }),
  laptop: on("desk", "Laptop", 0.34, 0.24, 0, "laptop", [B("metal", 0, 0, 0, 0.34, 0.24, 0.015), B("seat", 0, -0.02, 0.015, 0.28, 0.1, 0.003), B("scr", 0, -0.115, 0.015, 0.34, 0.02, 0.22)], { cover: "occupier", tag: "notebook computer" }),
  laptopstand: boxOn("desk", "Laptop stand", 0.26, 0.24, 0.1, 1500, "riser", "metal", "dark", { tag: "ergonomic" }),
  keyboard: on("desk", "Keyboard", 0.42, 0.14, 0, "keyboard", [B("metal", 0, 0, 0, 0.42, 0.14, 0.02), ...[-0.04, 0, 0.04].map((y) => B("white", 0, y, 0.02, 0.38, 0.025, 0.004))], { cover: "occupier", tag: "keys" }),
  mouse: on("desk", "Mouse and pad", 0.2, 0.18, 0, "mouse", [B("dark", 0, 0, 0, 0.2, 0.18, 0.004), S("white", 0, 0, 0.004, 0.065, 0.11, 0.05)], { cover: "occupier", tag: "mousepad" }),
  desktopcpu: under("desk", "Desktop CPU", 0.2, 0.42, 0, "cpu", [B("dark", 0, 0, 0, 0.2, 0.42, 0.42), B("metal", 0, 0.2, 0.42, 0.16, 0.03, 0.005)], { cover: "occupier", tag: "tower computer pc" }),
  dock: boxOn("desk", "Docking station", 0.16, 0.08, 0.03, 0, "dock", "dark", "glass", { cover: "occupier", tag: "usb hub" }),
  ipphone: on("desk", "IP desk phone", 0.2, 0.2, 0, "phone", [B("dark", 0, 0, 0, 0.2, 0.2, 0.07), B("seat", -0.06, 0, 0.07, 0.05, 0.19, 0.04), B("glass", 0.04, -0.04, 0.07, 0.08, 0.06, 0.01)], { cover: "occupier", tag: "telephone intercom" }),
  headset: on("desk", "Headset", 0.18, 0.1, 0, "headset", [B("dark", 0, -0.03, 0.14, 0.18, 0.03, 0.03), B("dark", -0.08, 0, 0, 0.03, 0.08, 0.12), B("dark", 0.08, 0, 0, 0.03, 0.08, 0.12)], { cover: "occupier", tag: "headphones" }),
  webcam: boxOn("desk", "Webcam", 0.1, 0.05, 0.04, 0, "webcam", "dark", "glass", { cover: "occupier", tag: "camera" }),
  tasklamp: on("light", "Desk task lamp", 0.18, 0.18, 3200, "desklamp", [C("dark", 0, 0, 0, 0.14, 0.02), C("dark", 0, -0.03, 0.02, 0.025, 0.36), S("gold", 0, 0.02, 0.36, 0.16, 0.16, 0.1)], { tag: "light" }),
  penstand: on("desk", "Pen stand", 0.09, 0.09, 300, "penstand", [C("dark", 0, 0, 0, 0.085, 0.11), C("gold", 0.015, 0, 0.08, 0.018, 0.13), C("red", -0.015, 0.01, 0.08, 0.018, 0.11)], { tag: "holder stationery organizer" }),
  books: on("desk", "Book stack", 0.22, 0.28, 1200, "books", [B("blue", 0, 0, 0, 0.22, 0.28, 0.035), B("paper", 0, 0, 0.035, 0.2, 0.26, 0.012), B("amb", 0.01, 0, 0.047, 0.18, 0.22, 0.03)], { tag: "reading" }),
  filetray: on("desk", "Document tray", 0.26, 0.33, 700, "tray", [B("dark", 0, 0, 0, 0.26, 0.33, 0.08), B("paper", 0, 0.01, 0.08, 0.21, 0.28, 0.01)], { tag: "in out papers" }),
  stapler: boxOn("desk", "Stapler", 0.14, 0.05, 0.05, 250, "stapler", "red", "dark", { tag: "stationery" }),
  deskmat: boxOn("desk", "Desk blotter mat", 0.7, 0.35, 0.005, 900, "deskmat", "dwood", "seat", { tag: "pad" }),
  nameplate: boxOn("signage", "Desk nameplate", 0.24, 0.06, 0.06, 800, "nameplate", "dwood", "gold", { tag: "name" }),
  charger: roundOn("desk", "Wireless charger", 0.1, 0.012, 1800, "wireless", "white", "green", { tag: "phone charging" }),
  bottle: on("desk", "Water bottle", 0.08, 0.08, 500, "bottle", [C("blue", 0, 0, 0, 0.072, 0.22), C("metal", 0, 0, 0.22, 0.045, 0.04)], { tag: "flask" }),
  deskplant: on("decor", "Tabletop plant", 0.18, 0.18, 800, "deskplant", [C("pot", 0, 0, 0, 0.13, 0.12), S("leaf", 0, 0, 0.09, 0.2, 0.2, 0.22), S("leaf2", 0.03, -0.02, 0.2, 0.12, 0.12, 0.13)], { tag: "succulent greenery" }),
  wastebin: under("hygiene", "Desk waste bin", 0.26, 0.26, 650, "bin", [C("dark", 0, 0, 0, 0.26, 0.32), C("seat", 0, 0, 0.32, 0.21, 0.006)], { tag: "dustbin trash" }),
  cabletray: under("elec", "Under-desk cable tray", 1.0, 0.12, 0, "cabletray", [B("metal", 0, 0, 0.58, 1.0, 0.12, 0.08), B("dark", 0, 0, 0.66, 0.9, 0.05, 0.01)], { cover: "elec", layer: "service", tag: "raceway wire management" }),

  // AV
  videobar: wall("av", "Video conferencing bar", 0.8, 0.1, 0.1, 1.75, 85000, "videobar", "dark", "glass", { tag: "vc camera teams zoom" }),
  confphone: on("av", "Speakerphone", 0.22, 0.22, 18000, "speakerphone", [C("dark", 0, 0, 0, 0.22, 0.05), C("green", 0, 0, 0.05, 0.12, 0.005)], { tag: "conference mic pod" }),
  tabletopbox: boxOn("av", "Table connectivity box", 0.3, 0.12, 0.015, 0, "cablebox", "dark", "metal", { cover: "elec", tag: "power hdmi cubby" }),
  controlpad: boxOn("av", "Room control tablet", 0.22, 0.16, 0.03, 15000, "tablet", "dark", "glass", { tag: "touch panel av" }),
  projector: ceil("av", "Ceiling projector", 0.4, 0.32, 75000, "projector", [B("dark", 0, 0, 2.5, 0.05, 0.05, 0.3), B("white", 0, 0, 2.38, 0.4, 0.32, 0.12), B("scr", 0.1, 0.17, 2.41, 0.08, 0.03, 0.06)], { tag: "av" }),
  projscreen: wall("av", "Projection screen", 2.4, 0.1, 1.4, 0.9, 22000, "projscreen", "dark", "white", { tag: "motorised av" }),
  interactive: wall("av", "Interactive display", 1.7, 0.08, 1.0, 0.85, 165000, "interactive", "dark", "blue", { tag: "smart board touch screen tv" }),
  videowall: wall("av", "LED video wall", 3.0, 0.1, 1.7, 0.8, 450000, "videowall", "dark", "blue", { tag: "screen display" }),
  tvstand: floor("av", "Mobile display stand", 1.5, 0.7, 95000, [B("scr", 0, 0, 0.9, 1.45, 0.08, 0.85), B("dark", -0.5, 0, 0, 0.05, 0.7, 0.06), B("dark", 0.5, 0, 0, 0.05, 0.7, 0.06), H(B("dark", 0, -0.05, 0, 0.1, 0.06, 1.2))], { icon: "tvstand", front: 1, tag: "tv trolley" }),
  ceilspeaker: ceil("av", "Ceiling speaker", 0.22, 0.22, 4500, "ceilspeaker", disc(0.22, "white", "metal"), { tag: "pa audio sound" }),
  wallspeaker: wall("av", "Wall speaker", 0.22, 0.18, 0.32, 2.0, 8000, "speaker", "dark", "seat", { layer: "service", tag: "audio" }),
  avrack: floor("av", "AV credenza", 1.6, 0.5, 38000, cabinet(1.6, 0.5, 0.6, "dwood", "dark", 3), { tag: "media console credenza rack" }),
  bookpanel: wall("av", "Room booking panel", 0.24, 0.05, 0.17, 1.35, 22000, "booking", "green", "glass", { tag: "scheduling tablet" }),
  mic: on("av", "Gooseneck microphone", 0.1, 0.16, 9000, "mic", [B("dark", 0, 0.03, 0, 0.1, 0.1, 0.03), C("dark", 0, 0, 0.03, 0.02, 0.3), C("metal", 0, -0.04, 0.32, 0.04, 0.05)], { tag: "delegate" }),
  kiosk: floor("av", "Digital kiosk", 0.6, 0.45, 95000, [B("dark", 0, 0, 0, 0.6, 0.15, 1.8), B("blue", 0, 0.06, 0.8, 0.52, 0.06, 0.9), B("metal", 0, 0, 0, 0.6, 0.45, 0.04)], { icon: "kiosk", front: 0.8, tag: "signage standee visitor check in" }),

  // IT
  netrack: floor("itav", "Network rack", 0.6, 0.8, 45000, [B("dark", 0, 0, 0, 0.6, 0.8, 1.6), B("blue", 0, 0.38, 0.2, 0.5, 0.06, 1.2)], { icon: "rack", front: 1, tag: "data cabinet switch" }),
  wallrack: wall("itav", "Wall-mount network rack", 0.6, 0.45, 0.5, 1.8, 12000, "rack", "dark", "blue", { tag: "switch hub" }),
  ups: floor("itav", "UPS unit", 0.6, 0.8, 140000, cabinet(0.6, 0.8, 1.2, "dark", "seat"), { icon: "ups", front: 0.9, tag: "power backup inverter" }),
  battery: floor("itav", "Battery bank", 1.2, 0.5, 85000, [B("dark", 0, 0, 0, 1.2, 0.5, 1.0), ...row(6, 1.14).map((x) => B("seat", x, 0, 1.0, 0.16, 0.42, 0.02))], { icon: "battery", front: 0.9, tag: "ups backup" }),
  wifi: ceil("itav", "Wi-Fi access point", 0.22, 0.22, 0, "wifi", disc(0.22, "white", "blue"), { cover: "occupier", tag: "wireless router internet" }),
  router: on("itav", "Router and modem", 0.25, 0.18, 0, "router", [B("dark", 0, 0, 0, 0.25, 0.18, 0.04), C("dark", -0.1, -0.07, 0.04, 0.02, 0.14), C("dark", 0.1, -0.07, 0.04, 0.02, 0.14), B("green", 0, 0.05, 0.04, 0.14, 0.02, 0.005)], { cover: "occupier", tag: "internet" }),
  datapoint: device("itav", "Data and voice outlet", 0, "data", "glass", 0.4, { cover: "elec", tag: "rj45 lan network" }, [0.1, 0.05, 0.1]),
  workbench: floor("itav", "IT workbench", 1.6, 0.75, 22000, table(1.6, 0.75, 0.9, "metal"), { front: 0.8, tag: "repair" }),

  // Electrical
  distboard: wall("elec", "Distribution board", 0.6, 0.15, 0.8, 1.1, 0, "panel", "metal", "amb", { cover: "elec", layer: "service", tag: "db breaker mcb electrical" }),
  ltpanel: floor("elec", "Main LT panel", 1.6, 0.6, 220000, cabinet(1.6, 0.6, 2.0, "metal", "metal", 3).concat([B("red", -0.5, 0.29, 1.4, 0.2, 0.04, 0.2)]), { icon: "panel", front: 1.0, tag: "switchgear electrical" }),
  socket: device("elec", "Power socket", 0, "socket", "white", 0.4, { cover: "elec", tag: "plug point outlet 5a 15a" }),
  switchboard: device("elec", "Light switch board", 0, "switch", "white", 1.2, { cover: "elec", tag: "switches dimmer" }, [0.16, 0.05, 0.1]),
  floorbox: { ...on("elec", "Floor box", 0.3, 0.3, 0, "floorbox", [B("metal", 0, 0, 0, 0.3, 0.3, 0.012), B("amb", 0, 0, 0.012, 0.18, 0.18, 0.004)]), mount: "mat", cover: "elec", layer: "service", tag: "power data outlet" },
  deskpower: boxOn("elec", "Desk power module", 0.28, 0.08, 0.06, 0, "powerstrip", "dark", "amb", { cover: "elec", layer: "service", tag: "socket usb strip" }),
  meter: device("elec", "Energy meter", 0, "meter", "glass", 1.5, { cover: "elec", tag: "kwh" }, [0.2, 0.1, 0.25]),
  occupancy: ceil("elec", "Occupancy sensor", 0.12, 0.12, 0, "sensor", disc(0.12, "white", "green"), { cover: "elec", tag: "motion pir" }),

  // Lighting
  linearlight: ceil("light", "Linear LED light", 2.2, 0.1, 0, "linear", tile(2.2, 0.1, "white", "lamp", 0.03), { cover: "light", layer: "service", stretch: true, tag: "profile strip lighting" }),
  panellight: ceil("light", "LED panel light", 0.6, 0.6, 0, "panellight", tile(0.6, 0.6, "metal", "lamp"), { cover: "light", tag: "2x2 troffer lighting" }),
  downlight: ceil("light", "Recessed downlight", 0.16, 0.16, 0, "downlight", disc(0.16, "white", "lamp"), { cover: "light", tag: "spot lighting" }),
  tracklight: ceil("light", "Track spotlight", 1.5, 0.12, 9000, "track", [B("dark", 0, 0, 2.75, 1.5, 0.05, 0.05), ...row(4, 1.4).map((x) => C("lamp", x, 0, 2.63, 0.1, 0.12))], { tag: "spot lighting" }),
  pendant: ceil("light", "Pendant light", 0.46, 0.46, 6500, "pendant", [H(C("dark", 0, 0, 2.2, 0.015, 0.6)), C("gold", 0, 0, 2.02, 0.46, 0.18), C("lamp", 0, 0, 2.005, 0.36, 0.015)], { layer: "kit", tag: "hanging lamp chandelier" }),
  ringlight: ceil("light", "Ring pendant light", 1.0, 1.0, 18000, "ring", [C("lamp", 0, 0, 2.2, 1.0, 0.06), C("dark", 0, 0, 2.19, 0.8, 0.08), H(C("dark", 0, 0, 2.26, 0.02, 0.54))], { layer: "kit", tag: "chandelier" }),
  cove: wall("light", "Cove light", 2.4, 0.08, 0.04, 2.6, 4500, "linear", "lamp", "lamp", { layer: "service", stretch: true, tag: "indirect strip" }),
  sconce: wall("light", "Wall sconce", 0.15, 0.12, 0.25, 1.8, 3500, "sconce", "gold", "lamp", { tag: "light" }),
  floorlamp: under("light", "Floor lamp", 0.4, 0.4, 9500, "floorlamp", [H(C("dark", 0, 0, 0, 0.28, 0.03)), H(C("dark", 0, 0, 0.03, 0.03, 1.25)), C("lamp", 0, 0, 1.28, 0.4, 0.3), C("gold", 0, 0, 1.58, 0.2, 0.01)], { tag: "standing light" }),

  // HVAC
  cassette: ceil("hvac", "Cassette AC unit", 0.85, 0.85, 0, "cassette", tile(0.85, 0.85, "white", "metal", 0.05), { cover: "hvac", tag: "air conditioning vrf" }),
  splitac: wall("hvac", "Split AC indoor unit", 1.0, 0.24, 0.3, 2.2, 42000, "splitac", "white", "glass", { layer: "service", tag: "air conditioner" }),
  diffuser: ceil("hvac", "Supply air diffuser", 0.6, 0.6, 0, "diffuser", tile(0.6, 0.6, "white", "metal", 0.03), { cover: "hvac", tag: "ventilation grille" }),
  slotdiff: ceil("hvac", "Linear slot diffuser", 1.5, 0.12, 0, "slot", tile(1.5, 0.12, "white", "dark", 0.03), { cover: "hvac", stretch: true, tag: "ventilation" }),
  returngrille: ceil("hvac", "Return air grille", 0.6, 0.6, 0, "grille", tile(0.6, 0.6, "white", "seat", 0.03), { cover: "hvac", tag: "ventilation" }),
  exhaust: ceil("hvac", "Exhaust fan", 0.3, 0.3, 0, "fan", disc(0.3, "white", "dark"), { cover: "hvac", tag: "ventilation" }),
  thermostat: device("hvac", "Thermostat", 0, "thermo", "glass", 1.4, { cover: "hvac", tag: "temperature controller" }),
  aircurtain: wall("hvac", "Air curtain", 1.8, 0.22, 0.2, 2.3, 28000, "aircurtain", "white", "metal", { layer: "service", tag: "entrance" }),
  airpurifier: under("hvac", "Air purifier", 0.36, 0.3, 18000, "airpurifier", [B("white", 0, 0, 0, 0.36, 0.3, 0.65), C("dark", 0, 0, 0.65, 0.24, 0.01)], { tag: "aqi filter" }),
  aqi: device("hvac", "Air quality sensor", 6500, "aqi", "green", 1.5, { tag: "co2 iaq monitor" }),
  ahu: floor("hvac", "Air handling unit", 2.4, 1.2, 380000, cabinet(2.4, 1.2, 1.8, "metal", "metal", 3), { icon: "cassette", front: 1.0, tag: "ahu" }),

  // Fire and safety
  extinguisher: wall("safety", "Fire extinguisher", 0.2, 0.2, 0.55, 0.5, 3200, "extinguisher", "red", "red", { layer: undefined, p: [C("red", 0, 0, 0.45, 0.18, 0.52), C("dark", 0, 0, 0.97, 0.08, 0.1), B("white", 0, 0.09, 0.65, 0.08, 0.01, 0.15)], tag: "abc safety" }),
  co2ext: wall("safety", "CO2 extinguisher", 0.2, 0.2, 0.6, 0.5, 4800, "extinguisher2", "red", "red", { layer: undefined, p: [C("red", 0, 0, 0.45, 0.18, 0.6), C("dark", 0, 0, 1.0, 0.185, 0.08), C("metal", 0, 0, 1.08, 0.06, 0.06)], tag: "electrical server safety" }),
  hosereel: wall("safety", "Fire hose reel", 0.7, 0.25, 0.8, 0.9, 0, "hosereel", "red", "white", { cover: "fire", layer: undefined, tag: "hydrant fhc" }),
  smokedet: ceil("safety", "Smoke detector", 0.14, 0.14, 0, "detector", disc(0.14, "white", "red"), { cover: "fire", tag: "fire alarm" }),
  heatdet: ceil("safety", "Heat detector", 0.14, 0.14, 0, "heat", disc(0.14, "white", "amb"), { cover: "fire", tag: "fire alarm pantry" }),
  sprinkler: ceil("safety", "Sprinkler head", 0.1, 0.1, 0, "sprinkler", disc(0.1, "metal", "red"), { cover: "fire", tag: "fire suppression" }),
  suppression: floor("safety", "Gas suppression cylinder", 0.45, 0.45, 185000, [C("red", 0, 0, 0, 0.4, 1.6), C("gold", 0, 0, 1.6, 0.12, 0.15)], { icon: "cylinder", front: 0.6, tag: "clean agent fm200 novec server" }),
  callpoint: device("safety", "Manual call point", 0, "callpoint", "red", 1.3, { cover: "fire", tag: "break glass fire alarm" }),
  hooter: device("safety", "Fire alarm sounder", 0, "alarm", "red", 2.2, { cover: "fire", tag: "hooter strobe siren" }, [0.14, 0.1, 0.14]),
  firepanel: wall("safety", "Fire alarm panel", 0.5, 0.14, 0.6, 1.2, 0, "firepanel", "red", "glass", { cover: "fire", layer: "service", tag: "repeater" }),
  exitsign: wall("safety", "Emergency exit sign", 0.4, 0.06, 0.18, 2.25, 0, "exit", "green", "white", { cover: "fire", layer: undefined, tag: "egress wayfinding" }),
  emlight: ceil("safety", "Emergency light", 0.3, 0.12, 0, "emlight", tile(0.3, 0.12, "white", "green", 0.06), { cover: "fire", tag: "backup lighting" }),
  fireblanket: wall("safety", "Fire blanket", 0.2, 0.06, 0.25, 1.4, 2200, "blanket", "red", "white", { tag: "kitchen" }),
  firstaid: wall("safety", "First aid kit", 0.4, 0.14, 0.35, 1.3, 3500, "firstaid", "white", "red", { tag: "medical" }),
  aed: wall("safety", "AED defibrillator", 0.4, 0.18, 0.45, 1.2, 125000, "aed", "green", "white", { tag: "medical emergency" }),
  evacmap: wall("safety", "Evacuation plan", 0.6, 0.05, 0.42, 1.4, 2500, "evac", "dark", "paper", { tag: "escape route map" }),
  safetysign: wall("safety", "Safety sign", 0.3, 0.05, 0.2, 1.6, 500, "warning", "red", "white", { tag: "no smoking caution" }),

  // Security
  cctv: ceil("security", "CCTV dome camera", 0.16, 0.16, 9500, "cctv", disc(0.16, "white", "scr", 0.1), { tag: "surveillance security" }),
  bulletcam: wall("security", "Bullet camera", 0.1, 0.25, 0.1, 2.4, 8500, "bulletcam", "white", "scr", { layer: "service", tag: "cctv" }),
  cardreader: device("security", "Access card reader", 12000, "card", "glass", 1.15, { tag: "rfid badge control" }, [0.08, 0.05, 0.12]),
  biometric: device("security", "Biometric attendance", 18000, "fingerprint", "green", 1.3, { tag: "fingerprint face access" }, [0.16, 0.05, 0.18]),
  pushbutton: device("security", "Exit push button", 1500, "button", "green", 1.15, { tag: "door release" }, [0.09, 0.05, 0.09]),
  emlock: wall("security", "Electromagnetic lock", 0.28, 0.06, 0.07, 2.03, 6500, "lock", "metal", "dark", { layer: "service", tag: "em maglock door" }),
  flapbarrier: floor("security", "Flap barrier", 1.4, 1.4, 280000, [B("metal", -0.6, 0, 0, 0.2, 1.4, 1.0), B("metal", 0.6, 0, 0, 0.2, 1.4, 1.0), B("red", -0.28, 0, 0.5, 0.42, 0.03, 0.8), B("red", 0.28, 0, 0.5, 0.42, 0.03, 0.8)], { front: 1, tag: "turnstile speed gate" }),
  turnstile: floor("security", "Tripod turnstile", 0.9, 0.6, 120000, [B("metal", -0.3, 0, 0, 0.3, 0.6, 1.0), B("dark", 0.15, 0, 0.9, 0.6, 0.05, 0.05)], { front: 1, tag: "gate" }),
  visitortab: on("security", "Visitor check-in tablet", 0.26, 0.2, 18000, "tablet", [B("dark", 0, 0, 0, 0.26, 0.18, 0.04), B("glass", 0, -0.05, 0.04, 0.26, 0.03, 0.18)], { tag: "ipad registration" }),
  register: boxOn("security", "Visitor register", 0.25, 0.32, 0.03, 500, "books", "dark", "red", { tag: "log book" }),
  doorbell: device("security", "Video door phone", 12000, "intercom", "glass", 1.4, { tag: "intercom bell" }, [0.18, 0.05, 0.14]),

  // Signage
  logosign: wall("signage", "Brand logo signage", 1.8, 0.06, 0.5, 1.6, 45000, "logo", "dark", "gold", { tag: "backlit letters reception" }),
  doorsign: wall("signage", "Room door sign", 0.25, 0.05, 0.1, 1.5, 1200, "doorsign", "dark", "white", { tag: "nameplate room" }),
  wayfinding: wall("signage", "Directional signage", 0.8, 0.05, 0.3, 2.0, 4500, "wayfinding", "dark", "white", { tag: "wayfinding arrow" }),
  hangsign: ceil("signage", "Hanging zone sign", 1.0, 0.06, 6000, "hangsign", [B("dark", -0.4, 0, 2.5, 0.01, 0.01, 0.3), B("dark", 0.4, 0, 2.5, 0.01, 0.01, 0.3), B("fab", 0, 0, 2.25, 1.0, 0.06, 0.25)], { layer: "kit", tag: "wayfinding" }),
  manifestation: wall("signage", "Glass manifestation band", 2.4, 0.05, 0.12, 1.2, 0, "frost", "white", "white", { cover: "paint", stretch: true, p: [B("white", 0, 0, 1.2, 2.4, 0.04, 0.12)], tag: "frosting film vinyl privacy" }),
  wallgraphic: wall("signage", "Branded wall graphic", 2.4, 0.05, 1.6, 0.6, 9500, "graphic", "fab", "amb", { tag: "mural vinyl" }),
  wcsign: wall("signage", "Washroom sign", 0.2, 0.05, 0.2, 1.5, 800, "wcsign", "blue", "white", { tag: "toilet restroom" }),
  standee: floor("signage", "Roll-up standee", 0.85, 0.3, 3500, [B("metal", 0, 0, 0, 0.85, 0.2, 0.08), B("blue", 0, 0, 0.08, 0.82, 0.04, 1.9)], { icon: "standee", front: 0.3, tag: "banner" }),

  // Decor
  rug: mat("decor", "Area rug", 3.0, 2.2, 16000, "rug", "dwood", "rug2", { stretch: true, layer: undefined, tag: "carpet" }),
  roundrug: { ...mat("decor", "Round rug", 2.2, 2.2, 12000, "roundrug", "rug", "rug2"), layer: undefined, p: [C("blue", 0, 0, 0.002, 2.2, 0.01), C("rug", 0, 0, 0.012, 2.0, 0.004)], tag: "carpet" },
  artwork: wall("decor", "Framed artwork", 0.9, 0.05, 1.0, 1.15, 8500, "art", "dwood", "paper", { p: [B("dwood", 0, 0, 1.15, 0.9, 0.05, 1.0), B("paper", 0, 0.022, 1.21, 0.78, 0.015, 0.88), S("amb", -0.1, 0.03, 1.5, 0.34, 0.02, 0.34), B("blue", 0.12, 0.03, 1.3, 0.3, 0.015, 0.25)], tag: "painting picture frame" }),
  clock: wall("decor", "Wall clock", 0.36, 0.06, 0.36, 2.0, 1800, "clock", "dark", "white", { tag: "time" }),
  vase: on("decor", "Vase with flowers", 0.24, 0.24, 2200, "vase", [C("white", 0, 0, 0, 0.14, 0.26), S("leaf", 0, 0, 0.22, 0.24, 0.24, 0.16), S("red", -0.05, 0, 0.32, 0.08, 0.08, 0.08), S("amb", 0.05, 0.03, 0.33, 0.08, 0.08, 0.08)], { tag: "floral arrangement" }),
  sculpture: on("decor", "Decor sculpture", 0.2, 0.2, 4500, "sculpture", [B("dark", 0, 0, 0, 0.18, 0.18, 0.05), S("gold", 0, 0, 0.05, 0.14, 0.14, 0.28)], { tag: "showpiece artefact" }),
  trough: floor("decor", "Trough planter", 1.8, 0.4, 14000, [B("dark", 0, 0, 0, 1.8, 0.4, 0.7), ...row(5, 1.7).map((x, i) => S(i % 2 ? "leaf" : "leaf2", x, 0, 0.62, 0.42, 0.4, 0.45))], { front: 0.05, tag: "green divider plants" }),
  tallplant: floor("decor", "Tall indoor tree", 0.8, 0.8, 14000, [C("dark", 0, 0, 0, 0.5, 0.5), H(C("dwood", 0, 0, 0.5, 0.06, 0.9)), S("leaf2", 0, 0, 1.1, 0.8, 0.8, 0.9), S("leaf", 0.15, -0.1, 1.5, 0.5, 0.5, 0.6)], { solid: [0, 0, 0.55, 0.55], front: 0.05, tag: "ficus plant" }),
  greenwall: wall("decor", "Green wall", 2.4, 0.15, 2.0, 0.4, 65000, "greenwall", "leaf2", "leaf", { p: [B("leaf2", 0, 0, 0.4, 2.4, 0.12, 2.0), ...Array.from({ length: 15 }, (_, i) => S(i % 3 ? "leaf" : "green", row(5, 2.3)[i % 5], 0.06, 0.5 + Math.floor(i / 5) * 0.62, 0.45, 0.12, 0.5))], tag: "vertical garden moss" }),
  scent: on("decor", "Scent diffuser", 0.14, 0.14, 3500, "scent", [C("white", 0, 0, 0, 0.14, 0.16), C("wood", 0, 0, 0.16, 0.05, 0.02)], { tag: "aroma fragrance" }),
  magazines: on("decor", "Magazines", 0.3, 0.24, 400, "magazines", [B("red", 0, 0, 0, 0.3, 0.22, 0.02), B("amb", 0.03, 0.02, 0.02, 0.22, 0.2, 0.01)], { tag: "brochure reading" }),

  // Fit-out and building
  flushdoor: door("Flush door", 0.95, 28500, "door", "wood", { tag: "swing entrance" }),
  glassdoor: door("Frameless glass door", 1.0, 38000, "glassdoor", "glass", { tag: "entrance" }),
  doubledoor: door("Double door", 1.8, 65000, "doubledoor", "glass", { tag: "main entrance" }),
  slidingdoor: door("Sliding door", 1.0, 42000, "slidingdoor", "glass", { tag: "barn" }),
  firedoor: door("Fire-rated door", 1.1, 55000, "firedoor", "red", { tag: "emergency" }),
  windowunit: { ...door("Glazed window", 2.4, 0, "window", "glass", { cover: "shell", stretch: true }), p: [B("glass", 0, 0, 0.6, 2.4, 0.06, 1.8), B("dark", 0, 0, 0.55, 2.4, 0.1, 0.05)], tag: "fenestration" },
  rollerblind: wall("fitout", "Roller blind", 2.4, 0.08, 0.9, 1.6, 7500, "blind", "metal", "paper", { stretch: true, p: [B("metal", 0, 0, 2.46, 2.4, 0.08, 0.08), B("paper", 0, 0.02, 1.7, 2.34, 0.03, 0.76)], tag: "curtain shade window" }),
  curtain: wall("fitout", "Acoustic curtain", 2.4, 0.12, 2.6, 0.05, 18000, "curtain", "dark", "fab", { stretch: true, tag: "drape" }),
  acousticpanel: wall("fitout", "Acoustic wall panel", 1.2, 0.06, 1.2, 0.9, 9500, "acousticpanel", "fab", "rug", { tag: "sound absorption pet" }),
  baffle: ceil("fitout", "Acoustic ceiling baffle", 0.1, 2.0, 0, "baffle", [B("dwood", 0, 0, 2.55, 0.08, 2.0, 0.25)], { cover: "ceil", layer: "kit", tag: "raft sound" }),
  column: floor("fitout", "Structural column", 0.6, 0.6, 0, [B("wall", 0, 0, 0, 0.6, 0.6, 2.8)], { cover: "shell", front: 0, tag: "pillar" }),
  featurewall: wall("fitout", "Fluted feature wall", 2.4, 0.08, 2.7, 0, 48000, "fluted", "dwood", "wood", { stretch: true, p: [B("dwood", 0, -0.01, 0, 2.4, 0.05, 2.7), ...row(16, 2.4).map((x) => B("wood", x, 0.02, 0, 0.08, 0.04, 2.7))], tag: "cladding panelling louvre" }),
  lowwall: floor("fitout", "Half-height partition", 2.4, 0.15, 16000, [B("wall", 0, 0, 0, 2.4, 0.15, 1.2), B("wood", 0, 0, 1.2, 2.4, 0.2, 0.04)], { stretch: true, front: 0, tag: "divider" }),
  foldwall: floor("fitout", "Operable folding wall", 3.6, 0.15, 160000, row(4, 3.6).map((x, i) => B(i % 2 ? "wood" : "dwood", x, i % 2 ? 0.02 : -0.02, 0, 0.88, 0.1, 2.7)), { stretch: true, front: 0, tag: "movable partition" }),
  skirting: wall("fitout", "Skirting", 2.4, 0.05, 0.08, 0, 0, "skirting", "dark", "dark", { cover: "paint", stretch: true, p: [B("dark", 0, 0, 0, 2.4, 0.03, 0.08)], tag: "baseboard" }),
  stair: floor("fitout", "Staircase", 2.6, 4.5, 0, [B("metal", 0, 0, 0, 2.6, 4.5, 0.05), ...Array.from({ length: 12 }, (_, i) => B(i % 2 ? "white" : "rug", -0.67, -2.0 + i * 0.28, 0, 1.2, 0.27, 0.16 * (i + 1) * 0.5 + 0.05)), ...Array.from({ length: 12 }, (_, i) => B(i % 2 ? "white" : "rug", 0.67, -2.0 + i * 0.28, 0.05, 1.2, 0.14, 0.01)), B("dark", 0, -0.46, 0, 0.1, 3.4, 1.0)], { cover: "shell", front: 0, tag: "steps flight" }),
  lift: floor("fitout", "Passenger lift", 2.2, 2.2, 0, [B("wall", 0, 0, 0, 2.2, 2.2, 0.05), B("metal", 0, 0, 0.05, 1.9, 1.9, 0.02), B("dark", 0, 1.0, 0, 1.1, 0.12, 2.1), B("seat", 0, 0, 0.07, 1.9, 0.04, 0.01), B("seat", 0, 0, 0.07, 0.04, 1.9, 0.01)], { cover: "shell", icon: "lift", front: 1.5, tag: "elevator" }),
  ramp: floor("fitout", "Access ramp", 1.5, 3.0, 45000, Array.from({ length: 10 }, (_, i) => B(i % 2 ? "metal" : "rug", 0, -1.35 + i * 0.3, 0, 1.5, 0.3, 0.3 - i * 0.028)), { icon: "ramp", front: 0, tag: "wheelchair accessible" }),
  handrail: wall("fitout", "Handrail", 2.4, 0.08, 0.05, 0.9, 9000, "rail", "metal", "metal", { stretch: true, p: [B("metal", 0, 0, 0.9, 2.4, 0.06, 0.05)], tag: "railing grab" }),
  shaft: floor("fitout", "Service shaft", 1.0, 0.8, 0, [B("wall", 0, 0, 0, 1.0, 0.8, 2.8), B("metal", 0, 0, 2.8, 0.8, 0.6, 0.01)], { cover: "shell", icon: "shaft", front: 0.6, tag: "duct riser" }),
  tactile: mat("fitout", "Tactile guiding path", 2.4, 0.3, 3500, "tactile", "amb", "gold", { stretch: true, layer: undefined, tag: "accessible guiding" }),

  // Hygiene and facility
  recyclebin: under("hygiene", "Segregated recycling bins", 0.9, 0.38, 6500, "recycle", row(3, 0.9).flatMap((x, i) => [B("dark", x, 0, 0, 0.28, 0.38, 0.75), B(["green", "blue", "red"][i], x, 0, 0.75, 0.28, 0.38, 0.05)]), { tag: "dustbin waste dry wet trash" }),
  pedalbin: under("hygiene", "Pedal bin", 0.3, 0.3, 1800, "bin", [C("metal", 0, 0, 0, 0.3, 0.45), C("dark", 0, 0, 0.45, 0.24, 0.01)], { tag: "dustbin trash" }),
  sanitizer: roundOn("hygiene", "Hand sanitizer", 0.08, 0.2, 400, "pump", "glass", "white", { tag: "hygiene" }),
  sanitizerstand: under("hygiene", "Sanitizer stand", 0.3, 0.3, 3500, "pump", [C("dark", 0, 0, 0, 0.3, 0.03), H(C("dark", 0, 0, 0, 0.04, 1.0)), B("white", 0, 0, 1.0, 0.16, 0.12, 0.25), B("glass", 0, 0, 1.25, 0.1, 0.06, 0.01)], { tag: "hygiene dispenser" }),
  doormat: mat("hygiene", "Entrance mat", 1.8, 1.0, 4500, "doormat", "dark", "seat", { layer: undefined, stretch: true, tag: "door mat" }),
  janitor: floor("hygiene", "Janitor trolley", 1.0, 0.55, 9500, [B("dark", 0, 0, 0.1, 1.0, 0.55, 0.05), B("amb", -0.22, 0, 0.15, 0.5, 0.5, 0.8), C("blue", 0.28, 0, 0.15, 0.4, 0.35)], { icon: "trolley", front: 0.3, tag: "housekeeping cleaning" }),
  tissues: boxOn("hygiene", "Tissue box", 0.22, 0.12, 0.08, 200, "tissue", "glass", "white", { tag: "napkin" }),

  // Washroom
  toilet: floor("wash", "Water closet", 0.45, 0.7, 22000, [B("white", 0, -0.25, 0.4, 0.42, 0.18, 0.4), S("white", 0, 0.06, 0.05, 0.4, 0.55, 0.42), C("glass", 0, 0.08, 0.44, 0.26, 0.01)], { front: 0.6, tag: "wc ewc toilet commode" }),
  indwc: floor("wash", "Indian water closet", 0.6, 0.9, 9000, [B("white", 0, 0, 0, 0.55, 0.85, 0.02), B("glass", 0, 0, 0.02, 0.24, 0.6, 0.01)], { front: 0.3, tag: "wc squat" }),
  urinal: floor("wash", "Urinal", 0.4, 0.35, 9000, [S("white", 0, 0, 0.45, 0.38, 0.35, 0.6), C("glass", 0, 0.04, 1.0, 0.2, 0.02)], { icon: "urinal", front: 0.6, tag: "toilet" }),
  basin: floor("wash", "Wash basin", 0.55, 0.45, 8500, [B("white", 0, 0, 0.75, 0.55, 0.45, 0.1), C("glass", 0, 0.03, 0.85, 0.32, 0.01), H(C("white", 0, -0.1, 0, 0.16, 0.75))], { icon: "basin", front: 0.6, tag: "sink handwash" }),
  vanity: floor("wash", "Vanity counter, 2 basins", 1.8, 0.6, 45000, [B("dark", 0, 0, 0.7, 1.8, 0.6, 0.12), C("white", -0.45, 0, 0.82, 0.42, 0.03), C("white", 0.45, 0, 0.82, 0.42, 0.03), C("glass", -0.45, 0, 0.85, 0.3, 0.005), C("glass", 0.45, 0, 0.85, 0.3, 0.005)], { front: 0.8, tag: "sink counter" }),
  cubicle: floor("wash", "Toilet cubicle", 1.0, 1.5, 32000, [B("seat", -0.48, 0, 0.1, 0.04, 1.5, 1.9), B("seat", 0.48, 0, 0.1, 0.04, 1.5, 1.9), B("dark", 0, 0.73, 0.1, 1.0, 0.04, 1.9)], { solid: [0, 0, 1, 1.5], front: 0.8, tag: "partition stall" }),
  shower: floor("wash", "Shower enclosure", 1.0, 1.0, 35000, [B("white", 0, 0, 0, 1, 1, 0.05), C("dark", 0, 0, 0.05, 0.12, 0.01), B("glass", 0, 0.48, 0.05, 1, 0.03, 2)], { icon: "shower", front: 0.6, tag: "bath gym" }),
  mirror: wall("wash", "Mirror", 0.6, 0.05, 0.8, 1.1, 4500, "mirror", "metal", "glass", { tag: "vanity" }),
  soap: wall("wash", "Soap dispenser", 0.12, 0.1, 0.22, 1.1, 1500, "pump", "white", "glass", { tag: "handwash" }),
  handdryer: wall("wash", "Hand dryer", 0.28, 0.18, 0.32, 1.1, 12000, "dryer", "white", "metal", { tag: "air" }),
  toweldisp: wall("wash", "Paper towel dispenser", 0.3, 0.12, 0.36, 1.2, 2500, "tissue", "white", "metal", { tag: "napkin" }),
  rollholder: wall("wash", "Toilet roll holder", 0.15, 0.12, 0.12, 0.65, 900, "roll", "metal", "white", { tag: "tissue" }),
  grabbar: wall("wash", "Accessible grab bar", 0.8, 0.1, 0.05, 0.8, 3500, "rail", "metal", "metal", { p: [B("metal", 0, 0.02, 0.8, 0.8, 0.05, 0.05)], tag: "handicap disabled rail" }),
  floortrap: { ...on("wash", "Floor drain", 0.15, 0.15, 1200, "drain", [B("metal", 0, 0, 0, 0.15, 0.15, 0.01), C("dark", 0, 0, 0.01, 0.09, 0.003)]), mount: "mat", tag: "trap" },
  geyser: wall("wash", "Water heater", 0.4, 0.4, 0.55, 2.0, 12000, "heater", "white", "red", { tag: "geyser boiler" }),
} satisfies Record<string, FitoutSpec>;

export type FitoutKind = keyof typeof FITOUT;
