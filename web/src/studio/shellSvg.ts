import type { Ring } from "./roomShape";
import type { Shell, ShellRoom, ShellSpaceKind } from "./shell";
import { formatPlanFeetInches } from "./planUnits";
import { doorMarks, LINE_STEP, NOTE_SCALE, outlineDimensions, shellLabels, type LabelStyle } from "./shellLabels";

type Pt = [number, number];

/** Colours for one kind of sheet. */
export type ShellInk = {
  id: string;
  floor: string;
  base: string;
  partition: string;
  column: string;
  line: string;
  glass: string;
  glassEdge: string;
  fixture: string;
  fixtureEdge: string;
  door: string;
  entry: string;
  exit: string;
  text: string;
  note: string;
  halo: string;
};

const TINT: Partial<Record<ShellSpaceKind, string>> = {
  lift: "#e3e8ee",
  shaft: "#e3e8ee",
  staircase: "#edf0f3",
  menwc: "#e2f1f5",
  womenwc: "#e2f1f5",
  accessible: "#e2f1f5",
  wc: "#e2f1f5",
  electrical: "#f7efdd",
  it: "#f7efdd",
  storeroom: "#f3f0ea",
  lobby: "#f8f9f4",
  reception: "#f8f9f4",
};
export const roomTint = (kind: string) => TINT[kind as ShellSpaceKind] ?? "#fbfcfd";

export const PLAN_INK: ShellInk = {
  id: "plan",
  floor: "#ffffff",
  base: "#16202c",
  partition: "#46566a",
  column: "#05090e",
  line: "#8a97a5",
  glass: "#bfe3ee",
  glassEdge: "#3b8aa3",
  fixture: "#ffffff",
  fixtureEdge: "#2f7d92",
  door: "#5b6b7c",
  entry: "#0b8f5a",
  exit: "#c2410c",
  text: "#16202c",
  note: "#4a5968",
  halo: "#ffffff",
};

/** One-colour linework for the blueprint sheet, on blue or white paper. */
export function sheetInk(white: boolean): ShellInk {
  const [paper, ink, muted, accent] = white ? ["#ffffff", "#101722", "#5a6875", "#8a5208"] : ["#143254", "#edf0f2", "#a9bfd6", "#f0b66c"];
  return { id: white ? "white" : "blue", floor: paper, base: ink, partition: muted, column: ink, line: muted, glass: paper, glassEdge: ink, fixture: paper, fixtureEdge: muted, door: ink, entry: accent, exit: accent, text: ink, note: muted, halo: paper };
}

const n3 = (value: number) => Math.round(value * 1000) / 1000;
const trace = (ring: Ring) => `M${ring.map(([x, y]) => `${n3(x)} ${n3(y)}`).join("L")}Z`;
export const ringPath = (rings: Ring[]) => rings.map(trace).join("");
const segment = ([ax, ay]: Pt, [bx, by]: Pt) => `M${n3(ax)} ${n3(ay)}L${n3(bx)} ${n3(by)}`;
export const escapeText = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** The two diagonals of a lift or shaft, along its own direction. */
export function crossOf(room: ShellRoom): Array<[Pt, Pt]> {
  const [c, s] = [Math.cos(room.angle), Math.sin(room.angle)];
  const uv = room.ring.map(([x, y]): Pt => [x * c + y * s, y * c - x * s]);
  // Each diagonal runs between the real corners nearest the ends of the box, so it never leaves the space.
  const corner = (u: number, v: number) => room.ring[uv.reduce((best, point, index) => (point[0] * u + point[1] * v > uv[best][0] * u + uv[best][1] * v ? index : best), 0)];
  return [[corner(-1, -1), corner(1, 1)], [corner(-1, 1), corner(1, -1)]];
}

export function floorMarkup(shell: Shell, ink: ShellInk) {
  const voids = shell.rooms.filter((room) => room.kind === "shaft" && /courtyard/i.test(room.name)).map((room) => room.ring);
  return `<path d="${ringPath([...shell.outline, ...voids])}" fill="${ink.floor}" fill-rule="evenodd"/>`;
}

const made = new WeakMap<Shell, Map<string, string>>();
/** The structure never changes, so its markup is built once for each sheet style. */
function once(shell: Shell, key: string, build: () => string) {
  const known = made.get(shell) ?? new Map<string, string>();
  made.set(shell, known);
  let markup = known.get(key);
  if (markup === undefined) known.set(key, (markup = build()));
  return markup;
}

/** What lies on the floor under the furniture: stairs, lifts, shafts, and sanitary fixtures. */
export function coreMarkup(shell: Shell, ink: ShellInk, pen: number) {
  return once(shell, `core ${ink.id} ${pen}`, () => {
    const lifts = shell.rooms.filter((room) => room.kind === "lift");
    const lines = [...shell.stairs.flatMap((stair) => stair.treads), ...shell.rooms.filter((room) => room.kind === "lift" || room.kind === "shaft").flatMap(crossOf)];
    return `<g pointer-events="none" stroke-linejoin="round"><path d="${lines.map(([a, b]) => segment(a, b)).join("")}" fill="none" stroke="${ink.line}" stroke-width="${n3(pen)}"/><path d="${ringPath(lifts.map((room) => room.ring))}" fill="none" stroke="${ink.base}" stroke-width="${n3(pen * 1.4)}"/><path d="${ringPath(shell.fixtures.map((fixture) => fixture.ring))}" fill="${ink.fixture}" stroke="${ink.fixtureEdge}" stroke-width="${n3(pen * 1.2)}"/></g>`;
  });
}

/** Everything that stands: walls, columns, glazing, and doors with their swings. */
export function structureMarkup(shell: Shell, ink: ShellInk, pen: number) {
  return once(shell, `structure ${ink.id} ${pen}`, () => {
    const walls = (kind: "base" | "partition") => {
      const color = kind === "base" ? ink.base : ink.partition;
      const list = shell.walls.filter((wall) => wall.kind === kind);
      return list.length ? `<path d="${list.map((wall) => ringPath([wall.ring, ...wall.holes])).join("")}" fill="${color}" fill-rule="evenodd" stroke="${color}" stroke-width="${n3(pen * 0.5)}"/>` : "";
    };
    let doors = "";
    for (const door of shell.doors) {
      const color = door.kind === "entry" ? ink.entry : door.kind === "exit" ? ink.exit : ink.door;
      const width = n3(pen * (door.kind === "entry" || door.kind === "exit" ? 2 : 1.3));
      let d = "";
      for (const { hinge, jamb, tip } of door.leaves) {
        const r = n3(Math.hypot(tip[0] - hinge[0], tip[1] - hinge[1]));
        const turn = (tip[0] - hinge[0]) * (jamb[1] - hinge[1]) - (tip[1] - hinge[1]) * (jamb[0] - hinge[0]);
        d += `${segment(hinge, tip)}A${r} ${r} 0 0 ${turn > 0 ? 1 : 0} ${n3(jamb[0])} ${n3(jamb[1])}`;
      }
      if (!door.leaves.length) {
        const [dx, dy] = [(Math.cos(door.angle) * door.width) / 2, (Math.sin(door.angle) * door.width) / 2];
        d = segment([door.at[0] - dx, door.at[1] - dy], [door.at[0] + dx, door.at[1] + dy]);
      }
      doors += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
    }
    return `<g pointer-events="none" stroke-linejoin="round"><path d="${ringPath(shell.glass)}" fill="${ink.glass}" stroke="${ink.glassEdge}" stroke-width="${n3(pen)}"/>${walls("partition")}${walls("base")}<path d="${ringPath(shell.columns)}" fill="${ink.column}"/>${doors}</g>`;
  });
}

const words = (x: number, y: number, size: number, fill: string, halo: string, weight: number, text: string, extra = "") =>
  // The halo is its own text, because some viewers ignore paint-order.
  [` stroke="${halo}" stroke-width="${n3(size * 0.24)}" stroke-linejoin="round" fill="${halo}" aria-hidden="true"`, ` fill="${fill}"`]
    .map((look) => `<text x="${n3(x)}" y="${n3(y)}" font-size="${n3(size)}" font-weight="${weight}" text-anchor="middle"${look}${extra}>${escapeText(text)}</text>`)
    .join("");

/** Room names with area and size, then the ENTRY and EXIT marks. */
export function labelMarkup(shell: Shell, ink: ShellInk, style: LabelStyle & { key: string }, markSize = 0.42) {
  return once(shell, `labels ${ink.id} ${style.key} ${style.units ?? ""}`, () => {
    let markup = "";
    for (const { x, y, size, lines } of shellLabels(shell, style)) {
      lines.forEach((line, index) => {
        const row = y + (index - (lines.length - 1) / 2) * size * LINE_STEP + size * 0.35 * (line.bold ? 1 : NOTE_SCALE);
        markup += words(x, row, line.bold ? size : size * NOTE_SCALE, line.bold ? ink.text : ink.note, ink.halo, line.bold ? 700 : 500, line.text);
      });
    }
    for (const mark of doorMarks(shell)) {
      const color = mark.kind === "entry" ? ink.entry : ink.exit;
      const [dx, dy] = [(mark.to[0] - mark.from[0]) / 0.8, (mark.to[1] - mark.from[1]) / 0.8];
      const [bx, by] = [mark.to[0] - dx * 0.3, mark.to[1] - dy * 0.3];
      markup += `<path d="${segment(mark.from, [bx, by])}" stroke="${color}" stroke-width=".09"/><path d="M${n3(mark.to[0])} ${n3(mark.to[1])}L${n3(bx - dy * 0.17)} ${n3(by + dx * 0.17)}L${n3(bx + dy * 0.17)} ${n3(by - dx * 0.17)}Z" fill="${color}"/>`;
      markup += words(mark.text[0], mark.text[1] + markSize * 0.35, markSize, color, ink.halo, 700, mark.kind.toUpperCase());
    }
    return `<g pointer-events="none">${markup}</g>`;
  });
}

/** Lengths of the outer face, drawn along the sides they measure. */
export function dimensionMarkup(shell: Shell, color: string, halo: string, size: number, unit: "m" | "mm" | "ft") {
  return once(shell, `dimensions ${color} ${n3(size)} ${unit}`, () => {
    let markup = "";
    for (const { a, b, text, angle, metres, curved } of outlineDimensions(shell, size * 1.9)) {
      const value = unit === "ft" ? formatPlanFeetInches(metres) : unit === "m" ? `${metres.toFixed(2)} m` : Math.round(metres * 1000).toLocaleString("en-US");
      if (value.length * size * 0.56 > metres) continue;
      if (!curved) {
        const [tx, ty] = [Math.cos(angle + Math.PI / 4) * size * 0.4, Math.sin(angle + Math.PI / 4) * size * 0.4];
        const tick = ([x, y]: Pt) => segment([x - tx, y - ty], [x + tx, y + ty]);
        markup += `<path d="${segment(a, b)}${tick(a)}${tick(b)}" fill="none" stroke="${color}" stroke-width="${n3(size * 0.07)}"/>`;
      }
      const [x, y] = text;
      markup += words(x, y + size * 0.35, size, color, halo, 500, curved ? `arc ${value}` : value, ` transform="rotate(${n3((angle * 180) / Math.PI)} ${n3(x)} ${n3(y)})"`);
    }
    return `<g pointer-events="none">${markup}</g>`;
  });
}
