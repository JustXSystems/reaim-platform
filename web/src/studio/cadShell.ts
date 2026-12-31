import { isDoorLayer, isOpenLayer, isStairLayer, isWallLayer, type CadFitting } from "./cadDraw";
import type { CadLabelModel, CadModel } from "./cadModel";
import { classifyLabel, roomTitle } from "./planLabels";
import {
  convexHull,
  edgeDistance,
  EMPTY,
  filled,
  fromRings,
  grow,
  intersect,
  isEmpty,
  labelPoint,
  open,
  orientedBox,
  region,
  regionArea,
  seal,
  shapeArea,
  shapeHas,
  shapesOf,
  strip,
  subtract,
  tidyRing,
  union,
  within,
  type Region,
  type Shape,
} from "./planGeometry";
import { polygonArea, polygonBox, polygonCentroid, polygonPerimeter, type Ring } from "./roomShape";
import { mapShell, type Shell, type ShellDoor, type ShellFixture, type ShellRoom, type ShellSpaceKind, type ShellStair } from "./shell";

type Pt = [number, number];
type Seg = { a: Pt; b: Pt; len: number; ux: number; uy: number; layer: string; group?: number; curve?: boolean };
type Leaf = { hinge: Pt; jamb: Pt; tip: Pt; r: number };

/** Walls closer than this are one construction, so the gap between them is never a room. */
const CAVITY = 0.17;
const MAX_WALL = 0.42;

/** `Math.hypot` guards against overflow that metres never reach, and is several times slower. */
const dist = (a: Pt, b: Pt) => {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return Math.sqrt(dx * dx + dy * dy);
};
const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

function segment(a: Pt, b: Pt, layer: string, group?: number): Seg {
  const len = dist(a, b);
  return { a, b, len, ux: (b[0] - a[0]) / (len || 1), uy: (b[1] - a[1]) / (len || 1), layer, group };
}

const along = (seg: Seg, point: Pt) => (point[0] - seg.a[0]) * seg.ux + (point[1] - seg.a[1]) * seg.uy;
const across = (seg: Seg, point: Pt) => (point[1] - seg.a[1]) * seg.ux - (point[0] - seg.a[0]) * seg.uy;
const parallel = (left: Seg, right: Seg, tolerance: number) => Math.abs(left.ux * right.uy - left.uy * right.ux) < tolerance;

/** Marks the short pieces that make up a rounded corner or a curved wall, so they are not mistaken for stray marks. */
function markCurves(segs: Seg[]) {
  if (segs.reduce((sum, seg) => sum + seg.len, 0) < 0.5) return segs;
  segs.forEach((seg, index) => {
    const follows = (other?: Seg) => Boolean(other && seg.ux * other.ux + seg.uy * other.uy > 0.8 && seg.ux * other.ux + seg.uy * other.uy < 0.9999);
    if (seg.len <= 0.25 && follows(segs[index - 1]) && follows(segs[index + 1])) seg.curve = true;
  });
  return segs;
}

/** Joins the tiny steps of a drawn curve into chords that stay within two millimetres of it. */
function chords(points: Pt[], tolerance = 0.002): Pt[] {
  if (points.length < 4) return points;
  const out = [points[0]];
  let start = 0;
  for (let end = 2; end < points.length; end += 1) {
    const line = segment(points[start], points[end], "");
    const strays = points.slice(start + 1, end).some((point) => line.len < 1e-6 || Math.abs(across(line, point)) > tolerance || along(line, point) < 0 || along(line, point) > line.len);
    if (!strays) continue;
    start = end - 1;
    out.push(points[start]);
  }
  return [...out, points[points.length - 1]];
}

function indexed(shapes: Shape[]) {
  const boxes = shapes.map((shape) => ({ shape, box: polygonBox(shape.ring) }));
  // Most questions are about the next few centimetres, so edges are kept by the square metre they cross.
  const cells = new Map<string, Array<[Pt, Pt]>>();
  for (const shape of shapes) {
    for (const ring of [shape.ring, ...shape.holes]) {
      ring.forEach((a, index) => {
        const b = ring[(index + 1) % ring.length];
        for (let x = Math.floor(Math.min(a[0], b[0])); x <= Math.floor(Math.max(a[0], b[0])); x += 1) {
          for (let y = Math.floor(Math.min(a[1], b[1])); y <= Math.floor(Math.max(a[1], b[1])); y += 1) (cells.get(`${x}:${y}`) ?? cells.set(`${x}:${y}`, []).get(`${x}:${y}`)!).push([a, b]);
        }
      });
    }
  }
  const inside = ([x, y]: Pt) => boxes.some(({ shape, box }) => x >= box.x && y >= box.y && x <= box.x + box.w && y <= box.y + box.d && shapeHas(shape, x, y));
  /** Distance to the nearest solid. Zero inside one. */
  return (point: Pt, limit = Infinity) => {
    let best = limit;
    if (limit <= 1) {
      if (inside(point)) return 0;
      for (let x = Math.floor(point[0] - limit); x <= Math.floor(point[0] + limit); x += 1) {
        for (let y = Math.floor(point[1] - limit); y <= Math.floor(point[1] + limit); y += 1) {
          for (const [a, b] of cells.get(`${x}:${y}`) ?? []) {
            const dx = b[0] - a[0];
            const dy = b[1] - a[1];
            const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
            const ox = point[0] - a[0] - t * dx;
            const oy = point[1] - a[1] - t * dy;
            best = Math.min(best, Math.sqrt(ox * ox + oy * oy));
          }
        }
      }
      return best;
    }
    for (const { shape, box } of boxes) {
      const dx = Math.max(box.x - point[0], 0, point[0] - box.x - box.w);
      const dy = Math.max(box.y - point[1], 0, point[1] - box.y - box.d);
      if (Math.hypot(dx, dy) >= best) continue;
      if (shapeHas(shape, point[0], point[1])) return 0;
      best = Math.min(best, edgeDistance(shape, point[0], point[1]));
    }
    return best;
  };
}

/** Parallel faces a wall's thickness apart enclose solid wall, whatever their direction. */
function pairedWalls(segs: Seg[], minOverlap: number, minGap = 0.02) {
  const quads: Ring[] = [];
  const covered = new Map<Seg, Array<[number, number]>>();
  const cell = 2;
  const grid = new Map<string, Seg[]>();
  const cells = (seg: Seg, pad: number) => {
    const out: string[] = [];
    for (let x = Math.floor((Math.min(seg.a[0], seg.b[0]) - pad) / cell); x <= Math.floor((Math.max(seg.a[0], seg.b[0]) + pad) / cell); x += 1) {
      for (let y = Math.floor((Math.min(seg.a[1], seg.b[1]) - pad) / cell); y <= Math.floor((Math.max(seg.a[1], seg.b[1]) + pad) / cell); y += 1) out.push(`${x}:${y}`);
    }
    return out;
  };
  for (const seg of segs) for (const key of cells(seg, 0)) (grid.get(key) ?? grid.set(key, []).get(key)!).push(seg);
  const order = new Map(segs.map((seg, index) => [seg, index]));
  for (const seg of segs) {
    const near = new Set(cells(seg, MAX_WALL).flatMap((key) => grid.get(key) ?? []));
    for (const other of near) {
      if (order.get(other)! <= order.get(seg)! || !parallel(seg, other, 0.05)) continue;
      const gap = Math.abs(across(seg, mid(other.a, other.b)));
      if (gap < minGap || gap > MAX_WALL) continue;
      const [t0, t1] = [along(seg, other.a), along(seg, other.b)].sort((left, right) => left - right);
      const [from, to] = [Math.max(0, t0), Math.min(seg.len, t1)];
      if (to - from < Math.max(minOverlap, Math.min(gap * 0.6, 0.1))) continue;
      const at = (t: number): Pt => [seg.a[0] + seg.ux * t, seg.a[1] + seg.uy * t];
      const facing = (point: Pt): Pt => {
        const t = along(other, point);
        return [other.a[0] + other.ux * t, other.a[1] + other.uy * t];
      };
      quads.push([at(from), at(to), facing(at(to)), facing(at(from))]);
      (covered.get(seg) ?? covered.set(seg, []).get(seg)!).push([from, to]);
      const back = [along(other, at(from)), along(other, at(to))].sort((left, right) => left - right) as [number, number];
      (covered.get(other) ?? covered.set(other, []).get(other)!).push(back);
    }
  }
  return { quads, covered };
}

/** Evenly spaced parallel lines at a stair pitch. */
function readStairs(segs: Seg[]) {
  const pool = segs.filter((seg) => seg.len >= 0.7 && seg.len <= 3.6);
  const used = new Set<Seg>();
  const stairs: ShellStair[] = [];
  for (const lead of pool) {
    if (used.has(lead)) continue;
    const middle = mid(lead.a, lead.b);
    const lines = pool
      .filter((seg) => !used.has(seg) && parallel(lead, seg, 0.03) && Math.abs(seg.len - lead.len) < lead.len * 0.12 && Math.abs(along(lead, mid(seg.a, seg.b)) - along(lead, middle)) < 0.3)
      .map((seg) => ({ seg, at: across(lead, mid(seg.a, seg.b)) }))
      .filter((line) => Math.abs(line.at) < 9)
      .sort((left, right) => left.at - right.at);
    const flights: Array<typeof lines> = [];
    let run: typeof lines = [];
    for (const line of lines) {
      const gap = run.length ? line.at - run[run.length - 1].at : 0;
      if (run.length && gap < 0.03) continue;
      const pitch = run.length > 1 ? run[1].at - run[0].at : gap;
      if (run.length && (gap < 0.23 || gap > 0.36 || Math.abs(gap - pitch) > 0.025)) {
        flights.push(run);
        run = [];
      }
      run.push(line);
    }
    flights.push(run);
    const flight = flights.filter((item) => item.length >= 5).find((item) => item.some((line) => line.seg === lead));
    if (!flight) continue;
    for (const line of lines) if (line.at >= flight[0].at - 0.05 && line.at <= flight[flight.length - 1].at + 0.05) used.add(line.seg);
    const box = orientedBox(flight.flatMap((line) => [line.seg.a, line.seg.b]));
    stairs.push({ ring: boxRing(box), treads: flight.map((line) => [line.seg.a, line.seg.b]) });
  }
  return { stairs, used };
}

function boxRing(box: { x: number; y: number; long: number; short: number; angle: number }): Ring {
  const [c, s] = [Math.cos(box.angle), Math.sin(box.angle)];
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => {
    const [u, v] = [(i * box.long) / 2, (j * box.short) / 2];
    return [box.x + u * c - v * s, box.y + u * s + v * c];
  });
}

/** Two diagonals crossing near their middles mark a shaft or a void, even when the shaft is not square. */
function readCrosses(segs: Seg[]) {
  const pool = segs.filter((seg) => seg.len >= 0.7 && seg.len <= 9);
  const used = new Set<Seg>();
  const rings: Ring[] = [];
  const middles = pool.map((seg) => mid(seg.a, seg.b));
  for (let i = 0; i < pool.length; i += 1) {
    const left = pool[i];
    const [x, y] = middles[i];
    const reach = left.len * 0.2;
    for (let j = i + 1; j < pool.length; j += 1) {
      const middle = middles[j];
      if (Math.abs(middle[0] - x) > reach || Math.abs(middle[1] - y) > reach) continue;
      const right = pool[j];
      if (Math.min(left.len, right.len) < Math.max(left.len, right.len) * 0.6 || dist(middles[i], middle) > reach) continue;
      const turn = left.ux * right.uy - left.uy * right.ux;
      if (Math.abs(turn) < 0.25) continue;
      const [qx, qy] = [right.a[0] - left.a[0], right.a[1] - left.a[1]];
      const [s, t] = [(qx * right.uy - qy * right.ux) / turn / left.len, (qx * left.uy - qy * left.ux) / turn / right.len];
      if (s < 0.3 || s > 0.7 || t < 0.3 || t > 0.7) continue;
      rings.push([left.a, right.a, left.b, right.b]);
      used.add(left);
      used.add(right);
    }
  }
  return { rings, used };
}

function swingOf(points: Pt[], arc?: { x: number; y: number; r: number }) {
  if (points.length < 6) return null;
  const [start, end] = [points[0], points[points.length - 1]];
  let center: Pt | null = arc ? [arc.x, arc.y] : null;
  if (!center) {
    const middle = points[Math.floor(points.length / 2)];
    const d = 2 * (start[0] * (middle[1] - end[1]) + middle[0] * (end[1] - start[1]) + end[0] * (start[1] - middle[1]));
    if (Math.abs(d) < 1e-9) return null;
    const [s2, m2, e2] = [start, middle, end].map(([x, y]) => x * x + y * y);
    center = [(s2 * (middle[1] - end[1]) + m2 * (end[1] - start[1]) + e2 * (start[1] - middle[1])) / d, (s2 * (end[0] - middle[0]) + m2 * (start[0] - end[0]) + e2 * (middle[0] - start[0])) / d];
  }
  const r = dist(center, start);
  if (r < 0.4 || r > 1.45 || points.some((point) => Math.abs(dist(center, point) - r) > r * 0.04)) return null;
  const sweep = points.slice(1).reduce((sum, point, index) => sum + dist(point, points[index]), 0) / r;
  if (sweep < 0.9 || sweep > 2) return null;
  return { hinge: center, ends: [start, end] as [Pt, Pt], r };
}

/** Rounded wall corners run on smoothly from the walls at both ends. A door swing meets its leaf and its jamb at a right angle. */
function roundedCorners(cad: CadModel) {
  const ends = new Map<string, Array<{ at: Pt; ux: number; uy: number }>>();
  const cell = (value: number) => Math.floor(value / 0.05);
  const curves = cad.paths.filter((path) => isWallLayer(path.layer) && path.points.length > 5 && swingOf(path.points, path.arc));
  if (!curves.length) return new Set<CadModel["paths"][number]>();
  const known = new Set(curves);
  for (const path of cad.paths) {
    if (!isWallLayer(path.layer) || known.has(path) || path.points.length < 2) continue;
    for (const seg of path.points.slice(1).map((point, index) => segment(path.points[index], point, ""))) {
      // The end of a door leaf and the end of a wall also line up with a swing, but they are only a wall's thickness long.
      if (seg.len < 0.45) continue;
      for (const at of [seg.a, seg.b]) (ends.get(`${cell(at[0])}:${cell(at[1])}`) ?? ends.set(`${cell(at[0])}:${cell(at[1])}`, []).get(`${cell(at[0])}:${cell(at[1])}`)!).push({ at, ux: seg.ux, uy: seg.uy });
    }
  }
  const joins = (at: Pt, next: Pt) => {
    const way = segment(at, next, "");
    for (let x = cell(at[0]) - 1; x <= cell(at[0]) + 1; x += 1) {
      for (let y = cell(at[1]) - 1; y <= cell(at[1]) + 1; y += 1) {
        if (ends.get(`${x}:${y}`)?.some((end) => dist(end.at, at) < 0.03 && Math.abs(end.ux * way.uy - end.uy * way.ux) < 0.2)) return true;
      }
    }
    return false;
  };
  return new Set(curves.filter(({ points }) => joins(points[0], points[1]) && joins(points[points.length - 1], points[points.length - 2])));
}

/** Finds which end of each swing is the jamb, using the drawn leaf and the walls beside it. */
function readLeaves(cad: CadModel, solid: (point: Pt, limit?: number) => number, corners: Set<CadModel["paths"][number]>): Leaf[] {
  const swings = cad.paths
    .filter((path) => !corners.has(path))
    .filter((path) => isDoorLayer(path.layer) || isWallLayer(path.layer))
    .map((path) => ({ path, swing: swingOf(path.points, path.arc) }))
    .filter((item) => item.swing)
    .map(({ path, swing }) => ({ ...swing!, group: path.group }));
  const leaves: Leaf[] = [];
  for (const swing of swings) {
    if (solid(swing.hinge, 0.4) >= 0.3) continue;
    const twin = swings.find((other) => other !== swing && Math.abs(other.r - swing.r) < 0.35 && dist(other.hinge, swing.hinge) > swing.r * 1.6 && swing.ends.some((end) => other.ends.some((tip) => dist(end, tip) < 0.15)));
    const scores = swing.ends.map((end, index) => {
      const other = swing.ends[1 - index];
      if (twin?.ends.some((tip) => dist(end, tip) < 0.15)) return -5;
      const leaf = cad.paths.some(
        (path) =>
          path.points.length <= 8 &&
          (swing.group === undefined ? isDoorLayer(path.layer) : path.group === swing.group) &&
          path.points.some((point) => dist(point, swing.hinge) < 0.09) &&
          path.points.some((point) => dist(point, other) < 0.09) &&
          !path.points.some((point) => dist(point, end) < 0.09),
      );
      // A closed door fills a gap in a wall, so the wall carries on past both of its ends.
      const [dx, dy] = [(end[0] - swing.hinge[0]) / swing.r, (end[1] - swing.hinge[1]) / swing.r];
      const past = (from: Pt, way: number) => Math.min(...[0.06, 0.12, 0.2].map((reach) => solid([from[0] + dx * reach * way, from[1] + dy * reach * way], 0.4)));
      return past(end, 1) * 2 + past(swing.hinge, -1) + Math.min(solid(end, 0.6), 0.6) * 0.5 - (leaf ? 0.5 : 0);
    });
    const jamb = scores[0] <= scores[1] ? 0 : 1;
    if (!twin && solid(swing.ends[jamb], 0.6) > 0.35) continue;
    if (leaves.some((leaf) => dist(leaf.hinge, swing.hinge) < 0.12 && dist(leaf.jamb, swing.ends[jamb]) < 0.2)) continue;
    leaves.push({ hinge: swing.hinge, jamb: swing.ends[jamb], tip: swing.ends[1 - jamb], r: swing.r });
  }
  return leaves;
}

function pairLeaves(leaves: Leaf[]): ShellDoor[] {
  const used = new Set<Leaf>();
  const doors: ShellDoor[] = [];
  for (const leaf of leaves) {
    if (used.has(leaf)) continue;
    used.add(leaf);
    const twin = leaves.find((other) => !used.has(other) && dist(other.jamb, leaf.jamb) < 0.15 && dist(other.hinge, leaf.hinge) > leaf.r * 1.6);
    if (twin) used.add(twin);
    const end = twin ? twin.hinge : leaf.jamb;
    doors.push({
      kind: "door",
      leaves: [leaf, ...(twin ? [twin] : [])].map(({ hinge, jamb, tip }) => ({ hinge, jamb, tip })),
      at: mid(leaf.hinge, end),
      width: dist(leaf.hinge, end),
      angle: axis(leaf.hinge, end),
    });
  }
  return doors;
}

/** Sliding doors are drawn as thin panels that run end to end on neighbouring tracks. */
function slidingDoors(cad: CadModel): ShellDoor[] {
  const panels = cad.paths.flatMap((path) => {
    if (path.arc || path.points.length < 4 || path.points.length > 5 || !(isWallLayer(path.layer) || isOpenLayer(path.layer))) return [];
    const box = orientedBox(convexHull(path.points));
    return box.short > 0.02 && box.short < 0.09 && box.long > 0.6 && box.long < 2.5 ? [box] : [];
  });
  const used = new Set<(typeof panels)[number]>();
  const doors: ShellDoor[] = [];
  for (const first of panels) {
    if (used.has(first)) continue;
    const [ux, uy] = [Math.cos(first.angle), Math.sin(first.angle)];
    const along = (box: typeof first) => (box.x - first.x) * ux + (box.y - first.y) * uy;
    const across = (box: typeof first) => (box.y - first.y) * ux - (box.x - first.x) * uy;
    const set = [first];
    used.add(first);
    for (let index = 0; index < set.length; index += 1) {
      for (const other of panels) {
        if (used.has(other) || Math.abs(Math.sin(other.angle - first.angle)) > 0.05 || Math.abs(across(other)) > 0.25) continue;
        const gap = Math.abs(along(other) - along(set[index])) - (other.long + set[index].long) / 2;
        if (gap > 0.08 || gap < -0.3) continue;
        used.add(other);
        set.push(other);
      }
    }
    const tracks = set.map(across);
    if (set.length < 2 || Math.max(...tracks) - Math.min(...tracks) < 0.02) continue;
    const from = Math.min(...set.map((box) => along(box) - box.long / 2));
    const to = Math.max(...set.map((box) => along(box) + box.long / 2));
    const [middle, track] = [(from + to) / 2, (Math.min(...tracks) + Math.max(...tracks)) / 2];
    doors.push({ kind: "glass", leaves: [], at: [first.x + ux * middle - uy * track, first.y + uy * middle + ux * track], width: to - from, angle: first.angle });
  }
  return doors;
}

const axis = (a: Pt, b: Pt) => ((Math.atan2(b[1] - a[1], b[0] - a[0]) % Math.PI) + Math.PI) % Math.PI;

const CODES = /^(?:UPS|BATTERY|EWC|WB|WBN|UR|PH|FT|HF|FD|HD|TD|SD|GB|UP|DN|DOWN|N|DG|EB|CCP|DUMMY|COMP|FUTURE|(?:O|I|B) ?\/ ?[CG].*|IC ?- ?\d+|RTCC.*|.*\bPNL\b.*|.*\bLVL\b.*|.*PARAPET.*|\(.*\)|[\d\W]+(?: ?[xX×] ?[\d\W]+)?)$/i;
const EQUIPMENT = /\b(?:table|sink|fryer|stemer|steamer|plate|rack|refrigerator|till|machine|basin|panel|switch|light|lamp|sensor|station|chair|sofa|desk\b(?!s))\b/i;
const ROOM_WORDS =
  /\b(?:room|rm|lobby|foyer|toilets?|washrooms?|restrooms?|kitchen|pantry|cafe\w*|canteen|dining|cell|cent(?:er|re)|shops?|stores?|storage|area|zone|reception|waiting|lift|elevator|stairs?|staircase|stairwell|shower|wash|dishwash|laundry|lab\w*|hall|office|cabin|gym|corridor|passage|wellness|faculty|pax|seats|meeting|conference|board|training|lounge|atrium|library|server|hub|ups|battery|ahu|bms|transport|security|reading|prayer|creche|workspace|workstations?|open|studio|deck|terrace|balcony|void|ramp|parking|bed\w*|living|consult\w*|treatment|clinic|staff|core|focus|recreation|games?|icres|medical|doctor)\b/i;
const SERVICES = /^(?:hvac|elec(?:trical)?|com|comms?|phe|plumbing|fhr|fhc|fire|duct|shaft|.*\bshaft)$/i;

/** A shower stands inside its washroom, so its name never divides one. */
const SHOWER = /^showers?$/i;

/** Notes, equipment, and sheet titles that use the same words as rooms. */
const NOTES = /\b(?:scheduler|position|(?:data|power|ups|access) points?|sockets?|satellite|sensors?|detectors?|duct|pipes?|bench(?:es)?|racks?|kva|kw|kgs?|panel|distribution board|db|msb|cylinder|consultants?|architects?|total area|carpet area|legend|below|above|void|machine room|dispenser|refrigerator|ceiling|gyp|alu|blinds?|provision|trap door|ffl|idu)\b|^(?:loc|note|ref)\b ?:|^(?:workstations?|wi-?fi \d.*)$/i;

/** Layers that hold the notes of one trade. Only a real room name is taken from them. */
const NOTE_LAYER = /ceil|light|lite|elec|power|ups|hvac|vrf|cable|cctv|fire|sprink|smoke|door|finish|floor|sched|comm|access|wld|rodent|nxg|novec|bill|equip|eqpn|speaker|grid|note|(?:^|[-_ ])(?:ac|tv)(?:$|[-_ ])/i;

/** Drops what is written under a room name, such as its area and wall height. */
function shortName(text: string) {
  const short = text
    .replace(/\b(?:room size|wall height|clear height|ceiling height|size)\b.*$/i, "")
    .replace(/[-\u2013,/ ]*\(?\b\d[\d,.]* ?(?:(?:sq\.? ?(?:ft|mt?r?s?|m)|sft|m2)\b|m\u00b2)\.?\)?/gi, "")
    .replace(/^(?:\d+ ?\/ ?\d+\b|\/)\s*/, "")
    .replace(/\b\d[\d.]* ?(?:m|mm|mts?)? ?[xX\u00d7] ?\d[\d.]* ?(?:m|mm|mts?)?\b/gi, "")
    .replace(/^\d{3,4} ?mm wide /i, "")
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[-\u2013,\s]+|[-\u2013,\s]+$/g, "");
  return short || text;
}

type Tag = { name: string; text: string; at: Pt; size: number; rank: number; added?: boolean };

function readTags(labels: CadLabelModel[]): Tag[] {
  return labels.flatMap((label) => {
    const text = shortName(label.text.replace(/\s+/g, " ").trim());
    if (!text || text.length > 48 || CODES.test(text) || NOTES.test(label.text.replace(/\s+/g, " ").trim())) return [];
    const service = SERVICES.test(text);
    const words = ROOM_WORDS.test(text) || /\blift\b/i.test(text.replace(/\./g, " "));
    if (EQUIPMENT.test(text) && !/\b(?:room|area|store)\b/i.test(text)) return [];
    // A width written along a passage describes it and does not divide the space it runs through.
    const rank = /^\d{3,4} ?mm wide/i.test(label.text.trim()) ? 1 : words ? 3 : service ? 2 : classifyLabel(text) || /^[A-Z][A-Za-z' .-]{3,}$/.test(text) ? 1 : 0;
    if (rank === 1 && NOTE_LAYER.test(label.layer ?? "")) return [];
    return rank ? [{ name: roomTitle(text), text, at: [label.x, label.y] as Pt, size: label.size ?? 0.15, rank }] : [];
  });
}

export function spaceKind(name: string): ShellSpaceKind {
  const text = name.replace(/\./g, " ").replace(/\s+/g, " ").trim();
  if (/lift lobby|elevator lobby/i.test(text)) return "lobby";
  if (/\b(?:lift|elevator)\b/i.test(text)) return "lift";
  if (/stair/i.test(text)) return "staircase";
  if (/\bramp\b/i.test(text)) return "ramp";
  if (SERVICES.test(text)) return "shaft";
  if (/^h toilet|handicap|disabled|accessible|divyang/i.test(text)) return "accessible";
  if (/\b(?:gents?|men|male)\b.*(?:toilet|wash|rest)|(?:toilet|wash|rest).*\b(?:gents?|men|male)\b/i.test(text)) return "menwc";
  if (/\b(?:ladies|women|female)\b.*(?:toilet|wash|rest)|(?:toilet|wash|rest).*\b(?:ladies|women|female)\b/i.test(text)) return "womenwc";
  if (/dish ?wash|hand ?wash|wash area|change room/i.test(text)) return "other";
  if (/electric|\bups\b|battery|a ?h ?u\b/i.test(text)) return "electrical";
  if (/hub room|server|\bbms\b/i.test(text)) return "it";
  if (/wellness|doctor|medical|first aid/i.test(text)) return "wellness";
  if (/store/i.test(text) && !/^store for/i.test(text)) return "storeroom";
  if (/recreation|games?\b/i.test(text)) return "lounge";
  return classifyLabel(name)?.kind ?? "other";
}

/** Casts rays from a printed name to the lines around it. Lift cars are drawn this way inside open shafts. */
function boxAround(point: Pt, segs: Seg[]): Ring | null {
  const near = segs.filter((seg) => seg.len > 0.8 && Math.abs(across(seg, point)) < 4 && along(seg, point) > -0.2 && along(seg, point) < seg.len + 0.2).sort((left, right) => Math.abs(across(left, point)) - Math.abs(across(right, point)));
  if (!near.length) return null;
  const { ux, uy } = near[0];
  const reach = (dx: number, dy: number) => {
    const hits = [-0.35, 0, 0.35].map((shift) => {
      const origin: Pt = [point[0] - dy * shift, point[1] + dx * shift];
      let best = Infinity;
      for (const seg of segs) {
        if (seg.len < 0.8) continue;
        const denominator = dx * seg.uy - dy * seg.ux;
        if (Math.abs(denominator) < 0.5) continue;
        const [qx, qy] = [seg.a[0] - origin[0], seg.a[1] - origin[1]];
        const t = (qx * seg.uy - qy * seg.ux) / denominator;
        const u = (qx * dy - qy * dx) / denominator;
        if (t > 0.05 && u > -0.02 && u < seg.len + 0.02) best = Math.min(best, t);
      }
      return best;
    });
    return hits.sort((left, right) => left - right)[1];
  };
  const [right, left, down, up] = [reach(ux, uy), reach(-ux, -uy), reach(-uy, ux), reach(uy, -ux)];
  const [w, d] = [left + right, up + down];
  if (!(w > 0.9 && d > 0.9 && w < 4.5 && d < 4.5)) return null;
  const at = (u: number, v: number): Pt => [point[0] + ux * u - uy * v, point[1] + uy * u + ux * v];
  return [at(-left, -up), at(right, -up), at(right, down), at(-left, down)];
}

function readFixtures(fittings: CadFitting[], labels: CadLabelModel[]): ShellFixture[] {
  const out: ShellFixture[] = [];
  const codes = labels.flatMap((label) => {
    const text = label.text.trim().toUpperCase();
    const kind = /^(?:EWC|WC|IWC)$/.test(text) ? "wc" : /^(?:WB|WHB|BASIN)$/.test(text) ? "basin" : /^(?:UR|URINAL)$/.test(text) ? "urinal" : null;
    // A lone WC may be the name of the room, so it never invents a fixture.
    return kind ? [{ kind, at: [label.x, label.y] as Pt, named: text === "WC" }] : [];
  }) as Array<{ kind: "wc" | "basin" | "urinal"; at: Pt; named: boolean }>;
  const items = fittings
    .filter((fitting) => fitting.kind === "fixture")
    .map((fitting) => {
      const ring = convexHull(fitting.points);
      const at = polygonCentroid(ring);
      const box = orientedBox(ring);
      const named = fitting.name ? (/WB/.test(fitting.name) ? "basin" : "wc") : null;
      return { ring, at, box, named: named as "wc" | "basin" | null };
    })
    .filter((item) => item.ring.length >= 3 && item.box.long >= 0.25 && item.box.long <= 1.1 && item.box.short >= 0.18);
  for (const code of codes) {
    const best = items
      .filter((item) => (!item.named || item.named === code.kind) && !out.some((other) => other.ring === item.ring))
      .map((item) => ({ item, gap: dist(item.at, code.at) }))
      .filter((entry) => entry.gap < 0.9)
      .sort((left, right) => left.gap - right.gap)[0];
    if (best) out.push({ kind: code.kind, ring: best.item.ring, at: best.item.at });
    else if (!code.named && !out.some((other) => other.kind === code.kind && dist(other.at, code.at) < 0.4)) {
      const r = code.kind === "wc" ? 0.25 : 0.2;
      out.push({ kind: code.kind, at: code.at, ring: Array.from({ length: 12 }, (_, index) => [code.at[0] + r * Math.cos((index * Math.PI) / 6), code.at[1] + r * Math.sin((index * Math.PI) / 6)] as Pt) });
    }
  }
  for (const item of items) {
    if (!item.named || out.some((other) => dist(other.at, item.at) < 0.5)) continue;
    out.push({ kind: item.named, ring: item.ring, at: item.at });
  }
  return out;
}

/** The end of a table left undrawn, as in an outline that was never closed. */
const MOST_OPEN = 0.9;
type Table = { path: CadModel["paths"][number]; at: Pt; long: number; seats: number };

/**
 * Tables drawn on a wall layer. The outline closes on itself, is deeper than any wall, stands clear of every other wall,
 * and has chairs around it. All four must hold, so a real wall is never taken away.
 */
function readTables(cad: CadModel): Table[] {
  const seats = (cad.fittings ?? []).filter((fitting) => fitting.kind === "seat").map((fitting) => fitting.points[0]);
  if (seats.length < 4) return [];
  return cad.paths.flatMap((path) => {
    const { points } = path;
    if (!isWallLayer(path.layer) || points.length < 5) return [];
    const open = dist(points[0], points[points.length - 1]);
    if (open > MOST_OPEN) return [];
    const ring = open > 0.02 ? points : points.slice(0, -1);
    const area = polygonArea(ring);
    if (area < 1 || area > 40) return [];
    const top = fromRings([ring]);
    if (isEmpty(grow(top, -MAX_WALL / 2)) || !isEmpty(grow(top, -0.95))) return [];
    const shape = { ring, holes: [] };
    const has = (point: Pt) => shapeHas(shape, ...point);
    const around = seats.filter((point) => has(point) || edgeDistance(shape, ...point) < 0.9);
    if (around.length < 4 || around.filter(has).length > around.length / 2) return [];
    const box = polygonBox(ring);
    const near = ([x, y]: Pt) => x > box.x - 0.5 && y > box.y - 0.5 && x < box.x + box.w + 0.5 && y < box.y + box.d + 0.5 && (has([x, y]) || edgeDistance(shape, x, y) < 0.5);
    const touched = cad.paths.some((other) => other !== path && (isWallLayer(other.layer) || isOpenLayer(other.layer)) && other.points.some((point, index) => {
      const next = other.points[index + 1];
      if (near(point)) return true;
      if (!next) return false;
      const steps = Math.ceil(dist(point, next) / 0.4);
      return Array.from({ length: Math.max(0, steps - 1) }, (_, step) => (step + 1) / steps).some((part) => near([point[0] + (next[0] - point[0]) * part, point[1] + (next[1] - point[1]) * part]));
    }));
    if (touched || (cad.hatches ?? []).some((hatch) => hatch.ring.some(near))) return [];
    const spot = labelPoint(shape);
    return [{ path, at: [spot.x, spot.y] as Pt, long: orientedBox(ring).long, seats: around.length }];
  });
}

/** Reads the building from CAD vectors. Furniture, equipment, planting, and sheet notes never reach it. */
export function buildShell(source: CadModel): { shell: Shell; x: number; y: number } | null {
  const issues: string[] = [];
  const tables = readTables(source);
  const cad = tables.length ? { ...source, paths: source.paths.filter((path) => !tables.some((table) => table.path === path)) } : source;
  const hatches = (cad.hatches ?? []).filter((hatch) => polygonArea(hatch.ring) > 0.004);
  const corners = roundedCorners(cad);
  const swings = new Set(cad.paths.filter((path) => !corners.has(path) && swingOf(path.points, path.arc)));
  const segsOf = (test: (layer: string) => boolean): Seg[] =>
    cad.paths.flatMap((path) => {
      if (!test(path.layer) || swings.has(path) || (path.arc && path.arc.r < 1.6 && !corners.has(path))) return [];
      const points = chords(path.points);
      return markCurves(points.slice(1).map((point, index) => segment(points[index], point, path.layer, path.group))).filter((seg) => seg.len > 0.015);
    });

  const wallHatches = hatches.filter((hatch) => !/hatch/i.test(hatch.layer) || !hatches.some((other) => isWallLayer(other.layer)));
  const hatchWalls = region(wallHatches.map((hatch) => ({ ring: hatch.ring, holes: hatch.holes ?? [] })));

  // Columns are compact solid fills, or round solids drawn as a circle.
  const columns: Ring[] = [];
  for (const hatch of wallHatches) {
    if (!hatch.solid && !/col/i.test(hatch.layer)) continue;
    const box = orientedBox(hatch.ring);
    if (box.short < 0.25 || box.long > 1.6 || box.long / box.short > 1.7 || polygonArea(hatch.ring) < box.long * box.short * 0.75) continue;
    if (!columns.some((ring) => dist(polygonCentroid(ring), [box.x, box.y]) < 0.2)) columns.push(tidyRing(hatch.ring));
  }

  // Many drawings fill only their columns or a few walls, so those fills say nothing about how the other walls are drawn.
  const filledWalls = subtract(hatchWalls, grow(fromRings(columns), 0.05));
  const drawnWalls = isEmpty(filledWalls) ? 0 : regionArea(fromRings(pairedWalls(segsOf((layer) => isWallLayer(layer) && !/clad/i.test(layer)), 0.3).quads));
  const linesOnly = isEmpty(filledWalls) || regionArea(filledWalls) < drawnWalls * 0.25;
  const hatchArea = new Map<string, { all: number; posts: number }>();
  for (const hatch of hatches) {
    const entry = hatchArea.get(hatch.layer) ?? { all: 0, posts: 0 };
    const area = polygonArea(hatch.ring);
    entry.all += area;
    if (columns.some((ring) => dist(polygonCentroid(ring), polygonCentroid(hatch.ring)) < 0.3)) entry.posts += area;
    hatchArea.set(hatch.layer, entry);
  }
  const hatched = (layer: string) => {
    const { all, posts } = hatchArea.get(layer) ?? { all: 0, posts: 0 };
    return all > 3 && (!linesOnly || posts > all * 0.5);
  };
  const partitionSegs = segsOf((layer) => isWallLayer(layer) && !hatched(layer) && !/clad/i.test(layer));
  const baseSegs = segsOf((layer) => isWallLayer(layer) && hatched(layer));
  const glassSegs = segsOf((layer) => isOpenLayer(layer) && !isDoorLayer(layer));
  const stairSegs = segsOf((layer) => isStairLayer(layer) && !isWallLayer(layer));

  const stairs = readStairs([...baseSegs, ...partitionSegs, ...stairSegs]);
  const crosses = readCrosses([...baseSegs, ...partitionSegs]);
  for (const path of cad.paths) {
    if (!path.arc || path.arc.r < 0.15 || path.arc.r > 0.6 || !isWallLayer(path.layer) || dist(path.points[0], path.points[path.points.length - 1]) > 0.01) continue;
    const at: Pt = [path.arc.x, path.arc.y];
    // Circles inside a shaft are pipes and ducts.
    if (crosses.rings.some((ring) => shapeHas({ ring, holes: [] }, ...at)) || columns.some((ring) => dist(polygonCentroid(ring), at) < 0.3)) continue;
    columns.push(tidyRing(path.points));
  }
  const clean = (seg: Seg) => !stairs.used.has(seg) && !crosses.used.has(seg);

  const faces = partitionSegs.filter(clean);
  const pairs = pairedWalls(faces, 0.04);
  // Drawings that draw each wall as one line have no pairs, so the line itself is the wall.
  const paired = faces.reduce((sum, seg) => sum + (pairs.covered.has(seg) ? seg.len : 0), 0);
  const total = faces.reduce((sum, seg) => sum + seg.len, 0);
  const lone = faces.filter((seg) => !pairs.covered.has(seg) && (seg.len > 0.25 || seg.curve));
  let partitions = fromRings(pairs.quads);
  // Walls whose two faces are both drawn. A single line may just be a railing or the edge of a slab.
  const thick = partitions;
  let base = hatchWalls;
  const singleLine = paired < total * 0.4;
  // Without hatched walls every wall line counts, including an outer face whose inner face is drawn room by room.
  if (singleLine) partitions = union(partitions, fromRings(lone.map((seg) => strip(seg.a, seg.b, 0.1, 0.05))));
  else if (linesOnly) partitions = union(partitions, fromRings(faces.filter((seg) => seg.len > 0.25 || seg.curve).map((seg) => (pairs.covered.has(seg) ? strip(seg.a, seg.b, 0.01, 0.005) : strip(seg.a, seg.b, 0.06, 0.03)))));
  else {
    const touches = indexed(shapesOf(union(partitions, base)));
    partitions = union(partitions, fromRings(lone.filter((seg) => seg.len > 0.6 && touches(seg.a, 0.2) < 0.08 && touches(seg.b, 0.2) < 0.08).map((seg) => strip(seg.a, seg.b, 0.05, 0.02))));
  }
  if (isEmpty(base) && isEmpty(partitions) && !baseSegs.length) return null;

  // A free-standing row of small closed boxes is a line of panels or racks. Hatched walls are always walls.
  const racks = shapesOf(union(base, partitions)).filter((shape) => {
    // The hollow core of a wall drawn as two faces is a long sliver, never a cell.
    const cells = shape.holes.filter((hole) => orientedBox(hole).short > 0.3).map(polygonArea);
    if (cells.length < 3 || cells.reduce((sum, cell) => sum + cell, 0) < polygonArea(shape.ring) * 0.4 || regionArea(intersect(region([shape]), base)) > shapeArea(shape) * 0.1) return false;
    const around = { ring: shape.ring, holes: [] };
    return cells.every((cell) => cell < 3) && polygonArea(shape.ring) < 40 && !crosses.rings.some((ring) => shapeHas(around, ...polygonCentroid(ring))) && !cad.labels.some((label) => ROOM_WORDS.test(label.text) && shapeHas(around, label.x, label.y));
  });
  if (racks.length) {
    const taken = grow(fromRings(racks.map((shape) => shape.ring)), 0.02);
    base = subtract(base, taken);
    partitions = subtract(partitions, taken);
  }

  // Symbols drawn on a wall layer are specks standing clear of everything else. Pieces of one wall lie close together, so they are judged as a group.
  const clusters = shapesOf(grow(union(base, partitions), 0.15));
  const large = indexed(clusters.filter((shape) => orientedBox(shape.ring).long > 1.3));
  // The short stub a door hangs on is a wall, however small it is.
  const hinges = cad.paths.flatMap((path) => {
    const swing = isDoorLayer(path.layer) ? swingOf(path.points, path.arc) : null;
    return swing ? [swing.hinge, ...swing.ends] : [];
  });
  const specks = clusters.filter((shape) => {
    const box = orientedBox(shape.ring);
    const at: Pt = [box.x, box.y];
    return box.long <= 1 && large(at, 1) >= 1 && !hinges.some((hinge) => dist(hinge, at) < box.long / 2 + 0.15) && !columns.some((ring) => dist(polygonCentroid(ring), at) < 0.6) && !glassSegs.some((seg) => dist(mid(seg.a, seg.b), at) < seg.len / 2 + 0.6);
  });
  if (specks.length) partitions = subtract(partitions, region(specks));

  const glassPairs = pairedWalls(glassSegs, 0.04, 0.008);
  const glass = union(fromRings(glassPairs.quads), fromRings(glassSegs.filter((seg) => !glassPairs.covered.has(seg) && seg.len > 0.4).map((seg) => strip(seg.a, seg.b, 0.05))));

  const solidAt = (...extra: Region[]) => indexed(shapesOf(union(base, partitions, glass, ...extra)));
  const solid = solidAt();
  const doors = pairLeaves(readLeaves(cad, solid, corners));
  for (const fitting of cad.fittings ?? []) {
    if (fitting.kind !== "glassdoor") continue;
    const box = orientedBox(convexHull(fitting.points));
    doors.push({ kind: "glass", leaves: [], at: [box.x, box.y], width: box.long, angle: box.angle });
  }
  const span = (door: ShellDoor, width: number, extend: number) => {
    const [dx, dy] = [(Math.cos(door.angle) * door.width) / 2, (Math.sin(door.angle) * door.width) / 2];
    return strip([door.at[0] - dx, door.at[1] - dy], [door.at[0] + dx, door.at[1] + dy], width, extend);
  };
  const closers = fromRings(doors.map((door) => span(door, 0.05, 0.12)));

  // Existing buildings draw glazing on the same layer as their hatched walls.
  const hatchEdge = indexed(shapesOf(hatchWalls));
  // Short double lines that touch no wall are panels and racks.
  const glazing = pairedWalls(baseSegs.filter((seg) => clean(seg) && seg.len > 1 && (seg.len > 2 || hatchEdge(seg.a, 0.2) < 0.15 || hatchEdge(seg.b, 0.2) < 0.15)), 1, 0.008);
  const flights = grow(fromRings(stairs.stairs.map((stair) => stair.ring)), 0.6);
  const doubles = shapesOf(subtract(fromRings(glazing.quads), hatchWalls)).map((pane) => region([pane])).filter((pane) => isEmpty(intersect(pane, flights)));
  const panes = doubles.filter((pane) => {
    const rim = grow(pane, 0.1);
    return shapesOf(intersect(rim, near(hatchWalls, rim))).length > 1;
  });
  let facade = union(...panes);
  const columnRegion = fromRings(columns);

  // A long line running from wall to wall is a wall that was drawn once.
  const anchored = indexed(shapesOf(subtract(union(base, partitions), grow(columnRegion, 0.02))));
  const spans = cad.paths.flatMap((path) => {
    if (!isWallLayer(path.layer) || !hatched(path.layer) || swings.has(path) || path.points.length < 2) return [];
    const points = chords(path.points);
    const segs = points.slice(1).map((point, index) => segment(points[index], point, path.layer));
    if (segs.reduce((sum, seg) => sum + seg.len, 0) < 3 || points.length > 40 || dist(points[0], points[points.length - 1]) < 3) return [];
    if (anchored(points[0], 0.3) > 0.12 || anchored(points[points.length - 1], 0.3) > 0.12) return [];
    const probes = segs.flatMap((seg) => [0.25, 0.5, 0.75].map((part): Pt => [seg.a[0] + seg.ux * seg.len * part, seg.a[1] + seg.uy * seg.len * part]));
    if (probes.filter((point) => anchored(point, 0.1) < 0.05).length > probes.length * 0.7) return [];
    const line = fromRings(segs.map((seg) => strip(seg.a, seg.b, 0.06, 0.04)));
    return isEmpty(intersect(line, flights)) && !crosses.rings.some((ring) => probes.some((point) => shapeHas({ ring, holes: [] }, ...point))) ? [line] : [];
  });
  partitions = union(partitions, ...spans);
  let barrier = seal(union(base, partitions, glass, facade, columnRegion, closers), 0.06);
  // Where walls meet, their faces leave a small empty square. It is part of the wall, unless a door or a window stands there.
  const solids0 = union(base, partitions, columnRegion);
  const lights = grow(union(glass, facade, closers), 0.03);
  const joints = [...shapesOf(subtract(seal(solids0, 0.06), solids0)), ...shapesOf(subtract(filled(barrier), barrier))].filter((shape) => {
    const joint = region([shape]);
    const size = shapeArea(shape);
    return size > 0.001 && size < 0.25 && orientedBox(shape.ring).long < 0.6 && isEmpty(grow(joint, -MAX_WALL / 2)) && isEmpty(intersect(joint, near(lights, joint)));
  });
  if (joints.length) {
    const fill = grow(region(joints), 0.002);
    partitions = union(partitions, fill);
    barrier = union(barrier, fill);
  }

  const clear = indexed(shapesOf(barrier));
  const tags: Tag[] = readTags(cad.labels).map((tag) => ({ ...tag, at: clearOf(clear, tag.at) }));
  // A staircase is a space of its own even when the drawing only shows its treads.
  for (const stair of stairs.stairs) {
    const at = polygonCentroid(stair.ring);
    if (!tags.some((tag) => spaceKind(tag.name) === "staircase" && dist(tag.at, at) < 5)) tags.push({ name: "Staircase", text: "", at: clearOf(clear, at), size: 0, rank: 3, added: true });
  }
  const spaces = () => shapesOf(subtract(filled(barrier), barrier)).filter((shape) => shapeArea(shape) > 0.25 && !isEmpty(grow(region([shape]), -CAVITY)));
  let faces2 = spaces();
  const hostOf = (list: Shape[], at: Pt) => list.find((shape) => shapeHas(shape, at[0], at[1]));

  // The diagonals of a real shaft end on its walls. Arrows and stair marks do not.
  const shafts = crosses.rings.map(convexHull).filter((ring) => polygonArea(ring) > 0.6 && ring.every((point) => clear(point, 0.4) < 0.3) && isEmpty(intersect(fromRings([ring]), flights)));
  for (const ring of shafts) {
    const area = polygonArea(ring);
    const host = hostOf(faces2, polygonCentroid(ring));
    if (area < 2.5 && host && shapeArea(host) > 14) continue;
    const held = tags.filter((tag) => shapeHas({ ring, holes: [] }, ...tag.at));
    for (const tag of held) if (tag.rank === 2) tag.rank = 3;
    if (!held.length && area > 1.5) tags.push({ name: "Shaft", text: "", at: clearOf(clear, polygonCentroid(ring)), size: 0, rank: 3, added: true });
  }

  // Lines drawn once, with no wall thickness, are walls only where a printed room depends on them.
  const keyOf = (a: Pt, b: Pt) => [...a, ...b].map((value) => value.toFixed(4)).join();
  const drawnOnce = new Set([...stairs.used, ...crosses.used].map((seg) => keyOf(seg.a, seg.b)));
  const weak: Cut[] = cad.paths.flatMap((path) => {
    if (!isWallLayer(path.layer) && !(isOpenLayer(path.layer) && !isDoorLayer(path.layer))) return [];
    if (swings.has(path) || (path.arc && path.arc.r < 1.6 && !corners.has(path))) return [];
    const points = chords(path.points);
    const segs = points.slice(1).map((point, index) => segment(points[index], point, path.layer)).filter((seg) => seg.len > 0.015 && !drawnOnce.has(keyOf(seg.a, seg.b)));
    if (segs.reduce((sum, seg) => sum + seg.len, 0) < 0.6) return [];
    return [{ item: fromRings(segs.map((seg) => strip(seg.a, seg.b, 0.04, 0.05))), lines: segs.map((seg) => [seg.a, seg.b]), width: 0.04, length: 0, drawn: true }];
  });
  // Glazing is drawn as close parallel lines. Whatever continues it end to end is part of the same face.
  const twinned = new Set([...glazing.covered.keys()].filter((seg) => anchored(mid(seg.a, seg.b), 0.1) > 0.02).map((seg) => keyOf(seg.a, seg.b)));
  const strong = new Set(weak.filter((cut) => cut.lines!.some(([a, b]) => twinned.has(keyOf(a, b)))));
  for (let size = -1; size !== strong.size; ) {
    size = strong.size;
    const ends = [...strong].flatMap((cut) => cut.lines!.flat()).filter((point) => anchored(point, 0.1) > 0.05);
    for (const cut of weak) if (!strong.has(cut) && cut.lines!.flat().some((point) => ends.some((end) => dist(end, point) < 0.02))) strong.add(cut);
  }
  // Shafts and stairs belong to the building even though nobody prints a name in them.
  const cores: Pt[] = [...shafts, ...stairs.stairs.map((stair) => stair.ring)].map((ring) => polygonCentroid(ring));
  const printed = tags.filter((tag) => tag.rank === 3 && spaceKind(tag.name) !== "lift").map((tag) => tag.at);
  const whole = (item: Region): Cut => ({ item, width: 0, length: 0, drawn: false });
  // Glazing is tried before any single line that happens to run closer, such as a ceiling edge.
  for (const [lines, reaches] of [[[...strong], [0, 0.15, 0.3, 0.5]], [weak, [0, 0.15, 0.3, 0.5, 0.75, 1]]] as Array<[Cut[], number[]]>) {
    const start = union(barrier, ...lines.map((line) => line.item));
    for (const reach of reaches) {
      const open = [...printed, ...cores].filter((at) => !hostOf(faces2, at) && clear(at, 0.05) > 0);
      if (!open.length) break;
      const gaps = reach ? shapesOf(subtract(seal(start, reach), start)).map((shape) => whole(region([shape]))) : [];
      const added = closeAround(barrier, lines, gaps, [...printed, ...cores], open);
      if (!added) continue;
      const reachOf = grow(added, 0.3);
      facade = union(facade, subtract(union(added, ...doubles.filter((pane) => regionArea(intersect(pane, near(reachOf, pane))) > regionArea(pane) * 0.5)), union(base, partitions)));
      barrier = seal(union(barrier, added), 0.03);
      faces2 = spaces();
    }
  }

  const doorSides = doors.flatMap((door) => [0.35, -0.35].map((reach): Pt => [door.at[0] - Math.sin(door.angle) * reach, door.at[1] + Math.cos(door.angle) * reach]));
  // A name printed across a wall belongs to the side that has no name of its own.
  // Lift cars are read on their own, so their names never crowd out the lobby they stand in.
  const main3 = (shape: Shape) => tags.filter((tag) => tag.rank === 3 && spaceKind(tag.name) !== "lift" && shapeHas(shape, ...tag.at));
  for (const tag of tags) {
    const host = tag.rank === 3 ? hostOf(faces2, tag.at) : undefined;
    if (!host || main3(host).length < 2) continue;
    const half = tag.text.length * tag.size * 0.42;
    for (const part of [-0.4, 0.4, -0.7, 0.7, -1, 1]) {
      const at: Pt = [tag.at[0] + half * part, tag.at[1]];
      const other = hostOf(faces2, at);
      if (!other || other === host || shapeArea(other) < (SHOWER.test(tag.name) ? 0.8 : 4) || main3(other).length || !doorSides.some((side) => shapeHas(other, ...side))) continue;
      tag.at = at;
      break;
    }
  }

  // Lift cars are drawn inside open shafts, so each is read from the lines around its own name.
  const linework = [...baseSegs, ...partitionSegs];
  const lifts: Array<{ tag: Tag; ring: Ring }> = [];
  for (const tag of tags) {
    if (spaceKind(tag.name) !== "lift") continue;
    const host = hostOf(faces2, tag.at);
    if (host && shapeArea(host) >= 1.5 && shapeArea(host) <= 12 && tags.filter((other) => shapeHas(host, other.at[0], other.at[1])).length === 1) continue;
    const ring = boxAround(tag.at, linework);
    if (ring) lifts.push({ tag, ring });
  }

  type Space = { shape: Shape; tags: Tag[] };
  const tagged = (shape: Shape): Space => ({ shape, tags: tags.filter((tag) => shapeHas(shape, tag.at[0], tag.at[1]) && !lifts.some((lift) => lift.tag === tag)) });
  let rooms: Space[] = faces2.flatMap((shape) => splitByNames(tagged(shape), tagged, weak, doorSides, (left, right) => issues.push(`${left} and ${right} share an open space. The line between them is estimated.`)));

  // Toilet cubicles belong to the washroom their door opens from.
  const fixtures = readFixtures(cad.fittings ?? [], cad.labels);
  const sides = (door: ShellDoor) => {
    const [nx, ny] = [-Math.sin(door.angle), Math.cos(door.angle)];
    return [1, -1].map((side) => [0.2, 0.35, 0.5].map((reach) => rooms.find((room) => shapeHas(room.shape, door.at[0] + nx * reach * side, door.at[1] + ny * reach * side))).find(Boolean));
  };
  for (let pass = 0; pass < 4; pass += 1) {
    let merged = false;
    for (const door of doors) {
      const [left, right] = sides(door);
      if (!left || !right || left === right) continue;
      const cubicle = [left, right].find((room) => shapeArea(room.shape) < 3.4 && !room.tags.some((tag) => tag.rank === 3) && fixtures.some((fixture) => fixture.kind === "wc" && shapeHas(room.shape, fixture.at[0], fixture.at[1])));
      if (!cubicle) continue;
      const host = cubicle === left ? right : left;
      if (host.tags.some((tag) => tag.rank === 3) && !host.tags.some((tag) => /wc|accessible/.test(spaceKind(tag.name)))) continue;
      const joined = shapesOf(union(region([cubicle.shape]), region([host.shape]), subtract(fromRings([span(door, 0.36, 0)]), union(base, partitions)))).sort((a, b) => shapeArea(b) - shapeArea(a))[0];
      rooms = rooms.filter((room) => room !== cubicle && room !== host);
      rooms.push({ shape: joined, tags: [...host.tags, ...cubicle.tags] });
      merged = true;
      break;
    }
    if (!merged) break;
    pass = 0;
  }

  const contains = (shape: Shape, point: Pt) => shapeHas(shape, point[0], point[1]);
  const named: ShellRoom[] = [];
  const kept: Shape[] = [];
  const doubts = new Set<Shape>();
  for (const space of rooms) {
    const shape = { ring: tidyRing(space.shape.ring), holes: space.shape.holes.filter((hole) => polygonArea(hole) > 0.03).map((hole) => tidyRing(hole)) };
    const area = shapeArea(shape);
    if (area < 0.3) continue;
    const ranked = space.tags
      .filter((tag) => tag.rank !== 2 || area < 12)
      .map((tag) => ({ ...tag, clear: edgeDistance(shape, ...tag.at) }))
      .sort((a, b) => b.rank - a.rank || Number(SHOWER.test(a.name)) - Number(SHOWER.test(b.name)) || (area > 60 ? b.clear - a.clear : b.size - a.size || b.clear - a.clear));
    // A minor name, such as a booth or a passage, marks one spot on a large open floor and is not the name of the floor.
    const spots = area > 80 && ranked.length && !ranked.some((tag) => tag.rank === 3 && !/^(?:passage|corridor)$/i.test(tag.name)) ? ranked.splice(0) : [];
    const lead = ranked[0];
    const doorCount = doors.filter((door) => sides(door).includes(space)).length;
    const treads = stairs.stairs.some((stair) => contains(shape, polygonCentroid(stair.ring)));
    const crossed = shafts.some((ring) => contains(shape, polygonCentroid(ring)));
    const wet = fixtures.some((fixture) => fixture.kind !== "basin" && contains(shape, fixture.at));
    // A space with no name, no door, and no stair, touching the outside, is an apron or a canopy.
    if (!lead && !doorCount && area < 0.8 && !crossed) continue;
    if (!lead && lifts.some((lift) => contains({ ring: shape.ring, holes: [] }, lift.tag.at))) continue;
    const doubtful = (!lead || lead.name === "Shaft") && !doorCount && !treads && !wet && !(crossed && area < 14) && !(area < 14 && enclosed(shape, base) > 0.75) && !(linesOnly && enclosed(shape, grow(singleLine ? partitions : thick, 0.1)) > 0.95);
    const shape2 = orientedBox(shape.ring);
    const guess: [string, ShellSpaceKind] = doorCount > 1 && !treads && !wet && (shape2.long > shape2.short * 3 || (doorCount > 2 && (2 * area) / polygonPerimeter(shape.ring) < 2)) ? ["Corridor", "other"] : treads ? ["Staircase", "staircase"] : wet ? ["Washroom", "wc"] : (crossed && area < 14) || area < 3 || (!doorCount && ((2 * area) / polygonPerimeter(shape.ring) < 0.9)) ? ["Shaft", "shaft"] : [area > 80 ? "Open Area" : "Unnamed Space", "other"];
    const spot = labelPoint(shape);
    const box = orientedBox(shape.ring);
    const zones = lead ? ranked.slice(1).filter((tag) => tag.rank === 3 && tag.name !== lead.name) : spots.filter((tag, index) => spots.findIndex((other) => other.name === tag.name) === index);
    named.push({
      name: lead?.name ?? guess[0],
      kind: lead ? spaceKind(lead.name) : guess[1],
      ring: shape.ring,
      holes: shape.holes,
      area,
      size: [box.long, box.short],
      angle: box.angle,
      // Large open spaces keep the printed position. Rooms carry their name in the clearest spot.
      at: lead && (zones.length || area > 60) && lead.clear > 1.2 ? lead.at : [spot.x, spot.y],
      printed: Boolean(lead && !lead.added),
      ...(zones.length ? { zones: zones.map((tag) => ({ name: tag.name, at: tag.at })) } : {}),
    });
    kept.push(shape);
    if (doubtful) doubts.add(shape);
  }
  for (const { tag, ring } of lifts) {
    const box = orientedBox(ring);
    named.push({ name: tag.name, kind: "lift", ring, holes: [], area: polygonArea(ring), size: [box.long, box.short], angle: box.angle, at: tag.at, printed: true });
  }
  if (!named.length) return null;

  // The outer face runs around the rooms and the walls that enclose them.
  // Nameless spaces without a door count only when the rest of the building surrounds them. Ramps and aprons do not.
  const sure = filled(seal(union(region(kept.filter((shape) => !doubts.has(shape))), base, partitions), 0.2));
  const sureFloor = shapesOf(filled(seal(union(region(kept.filter((shape) => !doubts.has(shape))), intersect(sure, grow(region(kept.filter((shape) => !doubts.has(shape))), 0.45))), 0.1)));
  for (const shape of doubts) {
    const spot = labelPoint(shape);
    if (sureFloor.some((part) => shapeHas(part, spot.x, spot.y))) continue;
    const at = kept.indexOf(shape);
    kept.splice(at, 1);
    named.splice(at, 1);
  }
  const floor = union(region(kept), fromRings(lifts.map((lift) => lift.ring)));
  const structure = union(base, partitions, columnRegion, glass, facade);
  const skirt = grow(floor, 0.45);
  const body = filled(seal(union(floor, intersect(structure, skirt), intersect(barrier, skirt)), 0.2));
  const posts = fromRings(columns.filter((ring) => !isEmpty(intersect(fromRings([ring]), skirt))));
  const parts = shapesOf(filled(union(open(body, 0.06), posts))).filter((shape) => shapeArea(shape) > 2).sort((left, right) => shapeArea(right) - shapeArea(left));
  if (!parts.length) return null;
  const main = parts.filter((part, index) => !index || shapeArea(part) > shapeArea(parts[0]) * 0.15 || named.some((room) => room.printed && room.area > 6 && contains(part, room.at)));
  if (main.length < parts.length) issues.push(`${parts.length - main.length} small structure${parts.length - main.length > 1 ? "s" : ""} standing apart from the building ${parts.length - main.length > 1 ? "were" : "was"} left out.`);
  const outline = main.map((shape) => tidyRing(shape.ring, 0.004));
  const site = grow(fromRings(outline), 0.02);
  const indoors = (point: Pt) => outline.some((ring) => contains({ ring, holes: [] }, point));

  const facing = (door: ShellDoor) => {
    const [nx, ny] = [-Math.sin(door.angle), Math.cos(door.angle)];
    const probe = (side: number, reach: number): Pt => [door.at[0] + nx * reach * side, door.at[1] + ny * reach * side];
    return {
      outside: [1, -1].filter((side) => !indoors(probe(side, 0.6))).length,
      beside: [1, -1].flatMap((side) => {
        const room = [0.2, 0.35, 0.5].map((reach) => named.find((item) => contains({ ring: item.ring, holes: item.holes }, probe(side, reach)))).find(Boolean);
        return room ? [room.kind] : [];
      }),
    };
  };
  const welcomes = (kinds: ShellSpaceKind[]) => kinds.some((kind) => kind === "reception" || kind === "lobby");
  // Sliding windows are drawn like sliding doors, so only a set opening into a lobby or reception is an entrance.
  for (const door of slidingDoors(cad)) {
    const { outside, beside } = facing(door);
    if (outside === 1 && welcomes(beside) && !doors.some((other) => dist(other.at, door.at) < (other.width + door.width) / 2)) doors.push(door);
  }
  for (const door of doors) {
    const { outside, beside } = facing(door);
    if (outside === 1) door.kind = door.kind === "glass" || welcomes(beside) ? "entry" : "exit";
    else if (beside.includes("shaft") && door.width < 0.95) door.kind = "shaft";
  }

  const inside = named.filter((room) => indoors(room.at) || indoors(room.ring[0]));
  named.splice(0, named.length, ...inside);
  for (const tag of tags) {
    if (tag.rank === 3 && !tag.added && !SHOWER.test(tag.name) && !lifts.some((lift) => lift.tag === tag) && !kept.some((shape) => contains(shape, tag.at))) issues.push(`${tag.name} is printed on the drawing but its walls do not close.`);
  }
  for (const room of named) if (!room.printed && room.kind === "other") issues.push(`A ${room.area.toFixed(1)} m² space has no name on the drawing.`);

  for (const table of tables) {
    const room = named.find((item) => contains({ ring: item.ring, holes: item.holes }, table.at));
    if (room) issues.push(`A ${table.long.toFixed(1)} m outline in ${room.name} is drawn as a wall with ${table.seats} chairs around it, so it was read as a table.`);
  }

  const solids = (item: Region, kind: "base" | "partition") => shapesOf(intersect(item, site)).filter((shape) => shapeArea(shape) > 0.002).map((shape) => ({ ring: tidyRing(shape.ring), holes: shape.holes.filter((hole) => polygonArea(hole) > 0.001).map((hole) => tidyRing(hole)), kind }));
  const box = polygonBox(outline.flat());
  const shell: Shell = {
    W: box.w,
    D: box.d,
    outline,
    walls: [...solids(base, "base"), ...solids(subtract(partitions, base), "partition")],
    columns: columns.filter((ring) => indoors(polygonCentroid(ring))),
    glass: shapesOf(intersect(subtract(union(glass, facade), union(base, partitions)), site)).filter((shape) => shapeArea(shape) > 0.004).map((shape) => tidyRing(shape.ring)),
    doors: doors.filter((door) => indoors(door.at)),
    stairs: stairs.stairs.filter((stair) => indoors(polygonCentroid(stair.ring))),
    fixtures: fixtures.filter((fixture) => indoors(fixture.at)),
    rooms: named.sort((left, right) => right.area - left.area),
    gross: outline.reduce((sum, ring) => sum + polygonArea(ring), 0),
    net: named.reduce((sum, room) => sum + room.area, 0),
    issues: [...new Set(issues)],
  };
  // A millimetre is finer than any drawing is built to, and keeps saved projects small.
  const snap = (value: number) => Math.round(value * 1000) / 1000;
  return { shell: mapShell(shell, ([x, y]) => [snap(x - box.x), snap(y - box.y)], { W: snap(box.w), D: snap(box.d), area: 1, length: 1, turn: 0 }), x: box.x, y: box.y };
}

/** How much of a space's edge is real base-building wall, from 0 to 1. */
function enclosed(shape: Shape, base: Region) {
  const rim = subtract(grow(region([shape]), 0.08), region([shape]));
  return regionArea(intersect(rim, base)) / Math.max(regionArea(rim), 1e-6);
}

/** Moves a printed name off the wall it overlaps, so it still finds its room. */
function clearOf(solid: (point: Pt, limit?: number) => number, at: Pt): Pt {
  if (solid(at, 0.05) > 0) return at;
  for (const reach of [0.15, 0.3, 0.45]) {
    for (let step = 0; step < 8; step += 1) {
      const next: Pt = [at[0] + reach * Math.cos((step * Math.PI) / 4), at[1] + reach * Math.sin((step * Math.PI) / 4)];
      if (solid(next, 0.05) > 0) return next;
    }
  }
  return at;
}

/** A possible boundary. Lines let each stretch of it be judged on its own. */
type Cut = { item: Region; lines?: Array<[Pt, Pt]>; width: number; length: number; drawn: boolean };

/** The part of a region around another one, so overlays only see the walls that matter. */
function near(item: Region, around: Region) {
  if (isEmpty(around)) return EMPTY;
  return within(item, polygonBox(shapesOf(around).flatMap((shape) => shape.ring)));
}

/**
 * Finds which cells face each other across every candidate boundary, then joins them in the order given.
 * A stretch stays only when joining its two sides would bring together groups that must be kept apart.
 */
function dissolve(cells: Shape[], candidates: Cut[], blocked: (point: Pt) => boolean, apart: (left: number[], right: number[], cut: Cut) => boolean): { kept: Set<Cut>; groups: number[][] } {
  const boxes = cells.map((shape) => polygonBox(shape.ring));
  // Probes land a few centimetres apart, so each only looks at the cells reaching into its own square metre.
  const grid = new Map<number, number[]>();
  const square = (x: number, y: number) => x * 65536 + y;
  boxes.forEach((box, index) => {
    for (let x = Math.floor(box.x); x <= Math.floor(box.x + box.w); x += 1) {
      for (let y = Math.floor(box.y); y <= Math.floor(box.y + box.d); y += 1) {
        const list = grid.get(square(x, y));
        if (list) list.push(index);
        else grid.set(square(x, y), [index]);
      }
    }
  });
  const cellAt = ([x, y]: Pt) => {
    for (const index of grid.get(square(Math.floor(x), Math.floor(y))) ?? []) {
      const box = boxes[index];
      if (x >= box.x && y >= box.y && x <= box.x + box.w && y <= box.y + box.d && shapeHas(cells[index], x, y)) return index;
    }
    return -1;
  };
  const parent = cells.map((_, index) => index);
  const members = new Map(cells.map((_, index) => [index, [index]]));
  const find = (index: number): number => (parent[index] === index ? index : (parent[index] = find(parent[index])));
  const regions: Region[] = [];
  const regionOf = (index: number) => (regions[index] ??= region([cells[index]]));
  // The same line can be offered twice, and what faces it never changes.
  const faced = new Map<unknown, Array<{ left: number; right: number; count: number }>>();
  const pairs = (cut: Cut) => {
    const known = faced.get(cut.lines ?? cut);
    if (known) return known;
    const fresh = facing(cut);
    faced.set(cut.lines ?? cut, fresh);
    return fresh;
  };
  const facing = (cut: Cut) => {
    const found = new Map<string, { left: number; right: number; count: number }>();
    const note = (left: number, right: number) => {
      if (left < 0 || right < 0 || left === right) return;
      const key = `${Math.min(left, right)}:${Math.max(left, right)}`;
      const entry = found.get(key) ?? { left, right, count: 0 };
      entry.count += 1;
      found.set(key, entry);
    };
    if (!cut.lines) {
      const rim = grow(cut.item, 0.006);
      const around = polygonBox(shapesOf(rim).flatMap((shape) => shape.ring));
      const beside = cells.flatMap((shape, index) => {
        const box = boxes[index];
        if (box.x > around.x + around.w || box.y > around.y + around.d || box.x + box.w < around.x || box.y + box.d < around.y) return [];
        // Meeting at a corner is not an opening between two cells.
        return regionArea(intersect(within(regionOf(index), around), rim)) > 0.0003 ? [index] : [];
      });
      beside.forEach((left, index) => beside.slice(index + 1).forEach((right) => note(left, right)));
      return [...found.values()];
    }
    for (const [a, b] of cut.lines) {
      const seg = segment(a, b, "");
      const steps = Math.max(3, Math.ceil(seg.len / 0.08));
      for (let step = 0; step < steps; step += 1) {
        const t = (seg.len * (step + 0.5)) / steps;
        const probe = (side: number) => {
          // Drawn lines may run side by side, so look past a neighbour. An estimated cut separates exactly what touches it.
          for (let off = cut.width / 2 + 0.003; off < (cut.drawn ? 0.2 : 0.012); off += cut.drawn ? 0.02 : 0.004) {
            const at: Pt = [a[0] + seg.ux * t - seg.uy * off * side, a[1] + seg.uy * t + seg.ux * off * side];
            const cell = cellAt(at);
            if (cell >= 0) return cell;
            if (blocked(at)) return -1;
          }
          return -1;
        };
        note(probe(1), probe(-1));
      }
    }
    return [...found.values()].filter((entry) => entry.count > 1);
  };
  const kept = new Set<Cut>();
  for (const cut of candidates) {
    for (const pair of pairs(cut)) {
      const [left, right] = [find(pair.left), find(pair.right)];
      if (left === right) continue;
      if (apart(members.get(left)!, members.get(right)!, cut)) {
        kept.add(cut);
        continue;
      }
      parent[right] = left;
      members.get(left)!.push(...members.get(right)!);
      members.delete(right);
    }
  }
  return { kept, groups: [...members.values()] };
}

/** Keeps just the stretches of the candidate lines and gaps that hold the wanted places apart from the outdoors. */
function closeAround(barrier: Region, lines: Cut[], gaps: Cut[], places: Pt[], open: Pt[]): Region | null {
  const everything = union(barrier, ...lines.map((line) => line.item), ...gaps.map((gap) => gap.item));
  const box = polygonBox(shapesOf(everything).flatMap((shape) => shape.ring));
  const world = fromRings([[[box.x - 3, box.y - 3], [box.x + box.w + 3, box.y - 3], [box.x + box.w + 3, box.y + box.d + 3], [box.x - 3, box.y + box.d + 3]]]);
  const cells = shapesOf(subtract(world, everything));
  const cellOf = (at: Pt) => cells.findIndex((cell) => shapeHas(cell, ...at));
  const outside = cellOf([box.x - 2, box.y - 2]);
  const held = new Set(places.map(cellOf).filter((index) => index >= 0 && index !== outside));
  if (!open.map(cellOf).some((index) => held.has(index))) return null;
  const far = (item: Region) => {
    let least = Infinity;
    for (const shape of shapesOf(item)) for (const point of shape.ring) for (const at of open) least = Math.min(least, dist(point, at));
    return least;
  };
  const order = (cuts: Cut[]) => cuts.map((cut) => ({ cut, far: far(cut.item) })).sort((left, right) => right.far - left.far).map((entry) => entry.cut);
  const wall = indexed(shapesOf(barrier));
  const holds = (group: number[]) => group.some((index) => held.has(index));
  const { groups } = dissolve(cells, [...order(gaps), ...order(lines)], (point) => wall(point, 0.01) === 0, (left, right) => (left.includes(outside) && holds(right)) || (right.includes(outside) && holds(left)));
  const area = (list: number[][]) => region(list.flat().map((index) => cells[index]));
  const [outer, inner] = [groups.filter((group) => group.includes(outside)), groups.filter(holds).filter((group) => !group.includes(outside))];
  if (!inner.length) return null;
  const added = intersect(subtract(everything, barrier), intersect(grow(area(outer), 0.16), grow(area(inner), 0.16)));
  return isEmpty(added) ? null : added;
}

type Named = { shape: Shape; tags: Tag[] };

/** Divides a space holding several printed rooms along drawn lines first, then across the narrowest openings between wall ends. */
function splitByNames(space: Named, tagged: (shape: Shape) => Named, weak: Cut[], doorSides: Pt[], estimated: (left: string, right: string) => void): Named[] {
  const names = space.tags.filter((tag) => tag.rank === 3 && !SHOWER.test(tag.name));
  if (names.length < 2 && shapeArea(space.shape) < 6) return [space];
  const softly = space.tags.filter((tag) => tag.rank === 1);
  const face = region([space.shape]);
  const lines = weak.filter((line) => !isEmpty(intersect(line.item, near(face, line.item))));
  const cuts: Cut[] = openings(space.shape).map((opening) => ({ item: fromRings([strip(opening.from, opening.to, 0.004, 0.01)]), lines: [[opening.from, opening.to]], width: 0.004, length: opening.length, drawn: false }));
  const cells = shapesOf(subtract(face, union(...cuts.map((item) => item.item), ...lines.map((line) => line.item))));
  const titles = cells.map((cell) => names.filter((tag) => shapeHas(cell, ...tag.at)).map((tag) => tag.name));
  const owner = titles.map((list) => list.length > 0);
  // One open space is often labelled with the same name several times.
  const alike = (left: number[], right: number[]) => new Set([...left, ...right].flatMap((index) => titles[index])).size === 1;
  const doorsIn = cells.map((cell) => doorSides.filter((at) => shapeHas(cell, ...at)).length);
  const soft = cells.map((cell) => softly.some((tag) => shapeHas(cell, ...tag.at)));
  const areas = cells.map(shapeArea);
  const total = (group: number[], values: number[]) => group.reduce((sum, index) => sum + values[index], 0);
  const named = (group: number[]) => group.some((index) => owner[index]);
  // A nameless space is still its own when several doors open onto it, or when it has a lesser name and room to stand in.
  const own = (group: number[]) => !named(group) && ((total(group, areas) > 6 && total(group, doorsIn) > 2) || (total(group, areas) > 12 && group.some((index) => soft[index])));
  const wide = cuts.filter((item) => item.length > 2.6).sort((left, right) => right.length - left.length);
  const tight = cuts.filter((item) => item.length <= 2.6).sort((left, right) => right.length - left.length);
  // Nameless stretches join each other before a named room can claim them, so a corridor is judged whole.
  // Door-sized openings wait their turn, or loose cells on both sides of one would join through it.
  const early = tight.filter((item) => item.length > 1.5).map((item) => ({ ...item, early: true }));
  const { kept, groups } = dissolve(cells, [...wide, ...early, ...tight, ...lines], (point) => !shapeHas(space.shape, ...point), (left, right, item) => {
    if (named(left) && named(right)) return item.drawn || !alike(left, right);
    if (!item.length) return false;
    const least = Math.min(total(left, areas), total(right, areas));
    // Nobody walks through less than half a metre.
    if (item.length < 0.5 && least > 2.5) return true;
    const against = (group: number[], other: number[]) => own(group) && !own(other) && total(other, areas) > 20 && item.length < (group.some((index) => soft[index]) ? 3.2 : 2.6);
    if (against(left, right) || against(right, left)) return true;
    return "early" in item && (named(left) || named(right));
  });
  if (groups.length < 2) return [space];
  // Closing by the width of a few drawn lines heals the boundaries that were taken away, never into a neighbour.
  const cellBoxes = cells.map((cell) => polygonBox(cell.ring));
  const parts = groups.map((group) => region(group.map((index) => cells[index])));
  const healed = parts
    .flatMap((part, index) => {
      const closed = seal(part, 0.06);
      const around = polygonBox(shapesOf(closed).flatMap((shape) => shape.ring));
      const others = cellBoxes.flatMap((box, cell) => (groups[index].includes(cell) || box.x > around.x + around.w || box.y > around.y + around.d || box.x + box.w < around.x || box.y + box.d < around.y ? [] : [cells[cell]]));
      return shapesOf(subtract(intersect(within(face, around), closed), region(others)));
    })
    .filter((part) => shapeArea(part) > 0.3)
    .map(tagged);
  for (const item of kept) {
    if (item.drawn || item.length <= 2.4 || "early" in item) continue;
    const rim = grow(item.item, 0.05);
    const beside = healed.filter((part) => part.tags.some((tag) => tag.rank === 3) && regionArea(intersect(rim, near(region([part.shape]), rim))) > 0.04).map((part) => part.tags.find((tag) => tag.rank === 3)!.name);
    if (beside.length > 1) {
      const [left, right] = beside.sort();
      estimated(left, right);
    }
  }
  return healed;
}

/** Straight openings from each wall end or corner to the wall it faces. */
function openings(shape: Shape) {
  const rings = [shape.ring, ...shape.holes];
  const signed = (points: Ring) => points.reduce((sum, [x, y], index) => sum + x * points[(index + 1) % points.length][1] - points[(index + 1) % points.length][0] * y, 0);
  const corners: Pt[] = rings.flatMap((points, ringIndex) => {
    const turn = Math.sign(signed(points)) * (ringIndex ? -1 : 1);
    return points.filter((b, index) => {
      const a = points[(index + points.length - 1) % points.length];
      const c = points[(index + 1) % points.length];
      const cross = ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) / (dist(a, b) * dist(b, c) || 1);
      return cross * turn < -0.3;
    });
  });
  const segs = rings.flatMap((points) => points.map((point, index) => segment(point, points[(index + 1) % points.length], ""))).filter((seg) => seg.len);
  const out: Array<{ from: Pt; to: Pt; length: number }> = [];
  for (const from of corners) {
    const found: typeof out = [];
    for (const seg of segs) {
      const t = Math.max(0, Math.min(seg.len, along(seg, from)));
      const to: Pt = [seg.a[0] + seg.ux * t, seg.a[1] + seg.uy * t];
      const length = dist(from, to);
      if (length < 0.25 || length > 4.5) continue;
      found.push({ from, to, length });
    }
    found.sort((left, right) => left.length - right.length);
    const taken: typeof out = [];
    for (const item of found) {
      if (taken.length > 3) break;
      const angle = Math.atan2(item.to[1] - from[1], item.to[0] - from[0]);
      // One opening per direction: the nearest wall hides everything behind it.
      if (taken.some((other) => Math.cos(Math.atan2(other.to[1] - from[1], other.to[0] - from[0]) - angle) > 0.9)) continue;
      if ([0.04, 0.2, 0.4, 0.6, 0.8, 0.96].some((part) => !shapeHas(shape, from[0] + (item.to[0] - from[0]) * part, from[1] + (item.to[1] - from[1]) * part))) continue;
      taken.push(item);
    }
    for (const item of taken) {
      const same = (other: (typeof out)[number]) => (dist(other.from, item.from) < 0.15 && dist(other.to, item.to) < 0.15) || (dist(other.from, item.to) < 0.15 && dist(other.to, item.from) < 0.15);
      if (!out.some(same)) out.push(item);
    }
  }
  return out;
}
