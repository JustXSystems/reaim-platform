import { turn } from "./geometry";
import type { Ring } from "./roomShape";

/**
 * Plans desks as whole team blocks. Instead of testing one desk at a time, every row position across the
 * floor is valued by the desks it would hold, and the set of rows that seats the most people is chosen.
 * Cross aisles run straight through all rows.
 */

export type Obstacle = { ring: Ring; holes?: Ring[] };
export type DeskSpot = { x: number; y: number; r: number; w: number; block: number };
export type DeskPlan = { desks: DeskSpot[]; q: number; spacing: Spacing };
/** Space between the chair zones of two rows, desks along one side of a block, the aisle between blocks, and the desk width. */
export type Spacing = { gap: number; run: number; cross: number; width: number };

/** A desk with its chair space, front to back. */
export const DESK_DEPTH = 1.5;
const STEP = 0.1;

/** The free floor of one space, sampled along the direction of the rows so any rectangle is checked at once. */
export class FreeFloor {
  private readonly nx: number;
  private readonly ny: number;
  private readonly sums: Int32Array;
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;

  /** `taken` tells which points are kept for something without an outline, such as a walking lane. */
  constructor(space: Obstacle, obstacles: Obstacle[], readonly q: number, taken?: (x: number, y: number) => boolean) {
    const [ux, uy] = turn(1, 0, q);
    const flat = (ring: Ring): Ring => ring.map(([x, y]) => [x * ux + y * uy, y * ux - x * uy]);
    const outer = flat(space.ring);
    this.u0 = Math.min(...outer.map(([u]) => u));
    this.v0 = Math.min(...outer.map(([, v]) => v));
    this.u1 = Math.max(...outer.map(([u]) => u));
    this.v1 = Math.max(...outer.map(([, v]) => v));
    this.nx = Math.ceil((this.u1 - this.u0) / STEP) + 1;
    this.ny = Math.ceil((this.v1 - this.v0) / STEP) + 1;
    const blocked = new Uint8Array(this.nx * this.ny).fill(1);
    this.sweep(blocked, [outer], 0);
    this.edges(blocked, outer);
    for (const hole of space.holes ?? []) {
      this.sweep(blocked, [flat(hole)], 1);
      this.edges(blocked, flat(hole));
    }
    for (const { ring, holes = [] } of obstacles) {
      const rings = [ring, ...holes].map(flat);
      this.sweep(blocked, rings, 1);
      for (const item of rings) this.edges(blocked, item);
    }
    if (taken) {
      for (let j = 0; j < this.ny; j += 1) {
        for (let i = 0; i < this.nx; i += 1) {
          if (blocked[j * this.nx + i]) continue;
          const [u, v] = [this.u0 + (i + 0.5) * STEP, this.v0 + (j + 0.5) * STEP];
          if (taken(u * ux - v * uy, u * uy + v * ux)) blocked[j * this.nx + i] = 1;
        }
      }
    }
    const wide = this.nx + 1;
    this.sums = new Int32Array(wide * (this.ny + 1));
    for (let j = 0; j < this.ny; j += 1) {
      let row = 0;
      for (let i = 0; i < this.nx; i += 1) {
        row += blocked[j * this.nx + i];
        this.sums[(j + 1) * wide + i + 1] = this.sums[j * wide + i + 1] + row;
      }
    }
  }

  private sweep(blocked: Uint8Array, rings: Ring[], value: number) {
    const cuts = new Map<number, number[]>();
    for (const ring of rings) {
      for (let index = 0; index < ring.length; index += 1) {
        const [x1, y1] = ring[index];
        const [x2, y2] = ring[(index + 1) % ring.length];
        if (y1 === y2) continue;
        const first = Math.max(0, Math.floor((Math.min(y1, y2) - this.v0) / STEP - 0.5));
        const last = Math.min(this.ny - 1, Math.ceil((Math.max(y1, y2) - this.v0) / STEP - 0.5));
        for (let j = first; j <= last; j += 1) {
          const y = this.v0 + (j + 0.5) * STEP;
          if (y1 > y === y2 > y) continue;
          const list = cuts.get(j);
          const x = x1 + ((x2 - x1) * (y - y1)) / (y2 - y1);
          if (list) list.push(x);
          else cuts.set(j, [x]);
        }
      }
    }
    for (const [j, list] of cuts) {
      list.sort((left, right) => left - right);
      for (let index = 0; index + 1 < list.length; index += 2) {
        const from = Math.max(0, Math.ceil((list[index] - this.u0) / STEP - 0.5));
        for (let i = from; i < this.nx && this.u0 + (i + 0.5) * STEP < list[index + 1]; i += 1) blocked[j * this.nx + i] = value;
      }
    }
  }

  /** Thin partitions can slip between two samples, so their outlines count as well. */
  private edges(blocked: Uint8Array, ring: Ring) {
    ring.forEach(([x1, y1], index) => {
      const [x2, y2] = ring[(index + 1) % ring.length];
      const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / (STEP / 2)));
      for (let step = 0; step <= steps; step += 1) {
        const i = Math.floor((x1 + ((x2 - x1) * step) / steps - this.u0) / STEP);
        const j = Math.floor((y1 + ((y2 - y1) * step) / steps - this.v0) / STEP);
        if (i >= 0 && j >= 0 && i < this.nx && j < this.ny) blocked[j * this.nx + i] = 1;
      }
    });
  }

  private readonly fits = new Map<number, Uint8Array>();
  /** Rows already worked out, since only the space between them changes from one spacing to the next. */
  readonly rows = new Map<string, Float64Array>();

  /** For every sample, whether a desk of this width fits with its corner there. */
  desks(width: number) {
    const known = this.fits.get(width);
    if (known) return known;
    const map = new Uint8Array(this.nx * this.ny);
    // A desk may start between two samples, so one more sample is kept clear than its width needs.
    const [w, d] = [Math.ceil(width / STEP - 0.01), Math.round(DESK_DEPTH / STEP)];
    const wide = this.nx + 1;
    for (let j = 0; j + d <= this.ny; j += 1) {
      for (let i = 0; i + w <= this.nx; i += 1) {
        map[j * this.nx + i] = this.sums[(j + d) * wide + i + w] - this.sums[j * wide + i + w] - this.sums[(j + d) * wide + i] + this.sums[j * wide + i] ? 0 : 1;
      }
    }
    this.fits.set(width, map);
    return map;
  }

  private readonly nexts = new Map<number, Int32Array>();

  /** For every sample, the next one in its row where a desk of this width fits. */
  next(width: number) {
    const known = this.nexts.get(width);
    if (known) return known;
    const map = this.desks(width);
    const next = new Int32Array(map.length);
    for (let j = 0; j < this.ny; j += 1) {
      let at = this.nx;
      for (let i = this.nx - 1; i >= 0; i -= 1) {
        if (map[j * this.nx + i]) at = i;
        next[j * this.nx + i] = at;
      }
    }
    this.nexts.set(width, next);
    return next;
  }

  get columns() {
    return this.nx;
  }

  get lines() {
    return this.ny;
  }

  at(u: number, v: number): [number, number] {
    const [ux, uy] = turn(1, 0, this.q);
    return [u * ux - v * uy, u * uy + v * ux];
  }
}

type RowSpot = { u: number; v: number; back: boolean; bay: number };
type Kind = "pair" | "low" | "high";

/**
 * What the desks of one row are worth at a given position, bay by bay. All positions are whole samples.
 * The desks themselves are only listed when `spots` is given, since most rows are valued and never used.
 */
function rowAt(floor: FreeFloor, line: number, kind: Kind, phase: number, spacing: Spacing, least: number, spots?: RowSpot[]) {
  const width = Math.round(spacing.width / STEP);
  const bay = spacing.run * width;
  const pitch = bay + Math.round(spacing.cross / STEP);
  const fits = floor.desks(spacing.width);
  const next = floor.next(spacing.width);
  const nx = floor.columns;
  const low = line * nx;
  const deep = Math.round(DESK_DEPTH / STEP);
  const high = kind === "pair" && line + deep < floor.lines ? (line + deep) * nx : -1;
  let value = 0;
  for (let start = phase - pitch, index = 0; start < nx; start += pitch, index += 1) {
    let count = 0;
    const from = spots?.length ?? 0;
    for (let i = Math.max(0, start), end = Math.min(nx, start + bay); i + width <= end; ) {
      const first = fits[low + i];
      const second = high >= 0 ? fits[high + i] : 0;
      if (!first && !second) {
        i = high >= 0 ? Math.min(next[low + i], next[high + i]) : next[low + i];
        continue;
      }
      count += first + second;
      if (spots) {
        const u = floor.u0 + (i + width / 2) * STEP;
        // `back` desks have their chair on the low side, so two of them back to back share one spine.
        if (first) spots.push({ u, v: floor.v0 + (line + deep / 2) * STEP, back: kind !== "high", bay: index });
        if (second) spots.push({ u, v: floor.v0 + (line + deep * 1.5) * STEP, back: false, bay: index });
      }
      i += width;
    }
    if (count < least) {
      if (spots) spots.length = from;
      continue;
    }
    // Fewer, larger blocks are worth more than the same desks in many small ones.
    value += count - 0.2;
  }
  return value;
}

/** The best set of rows for one direction and one position of the cross aisles. */
function pack(floor: FreeFloor, phase: number, spacing: Spacing, least: number): DeskSpot[] {
  const count = floor.lines;
  const fewest = (kind: Kind) => (kind === "pair" ? least : Math.max(1, Math.ceil(least / 2)));
  const key = [phase, spacing.run, spacing.cross, spacing.width, least].join();
  const known = floor.rows.get(key) ?? floor.rows.set(key, new Float64Array(count * 3).fill(-1)).get(key)!;
  const kinds: Array<{ kind: Kind; depth: number; gap: number }> = [
    { kind: "pair", depth: DESK_DEPTH * 2, gap: spacing.gap },
    { kind: "low", depth: DESK_DEPTH, gap: Math.max(0.5, spacing.gap) },
    { kind: "high", depth: DESK_DEPTH, gap: Math.max(0.5, spacing.gap) },
  ];
  const best = new Float64Array(count + 1);
  const chosen: Array<{ start: number; kind: Kind; from: number } | null> = new Array(count + 1).fill(null);
  for (let end = 1; end <= count; end += 1) {
    best[end] = best[end - 1];
    for (const [index, { kind, depth, gap }] of kinds.entries()) {
      const start = end - Math.round(depth / STEP);
      if (start < 0) continue;
      const row = known[start * 3 + index] >= 0 ? known[start * 3 + index] : (known[start * 3 + index] = rowAt(floor, start, kind, phase, spacing, fewest(kind)));
      if (!row) continue;
      const from = Math.max(0, start - Math.round(gap / STEP));
      // A back-to-back row wins a tie, because it needs one aisle for two rows.
      const total = best[from] + row - (kind === "pair" ? 0 : 0.3);
      if (total > best[end] + 1e-9) {
        best[end] = total;
        chosen[end] = { start, kind, from };
      }
    }
  }
  const out: DeskSpot[] = [];
  let block = 0;
  for (let end = count; end > 0; ) {
    const pick = chosen[end];
    if (!pick) {
      end -= 1;
      continue;
    }
    let bay = -1;
    const spots: RowSpot[] = [];
    rowAt(floor, pick.start, pick.kind, phase, spacing, fewest(pick.kind), spots);
    for (const spot of spots) {
      if (spot.bay !== bay) block += 1;
      bay = spot.bay;
      const [x, y] = floor.at(spot.u, spot.v);
      out.push({ x, y, r: floor.q + (spot.back ? 2 : 0), w: spacing.width, block });
    }
    end = pick.from;
  }
  return out;
}

/** Every arrangement worth comparing in one direction, best first. */
export function packDesks(floor: FreeFloor, spacing: Omit<Spacing, "run">, runs: number[], least: number, keep = 2): DeskPlan[] {
  const plans: DeskPlan[] = [];
  for (const run of runs) {
    const whole = { ...spacing, run };
    const pitch = run * spacing.width + spacing.cross;
    const tries = Math.max(3, Math.round(pitch / 1));
    for (let index = 0; index < tries; index += 1) {
      const desks = pack(floor, Math.round((pitch * index) / tries / STEP), whole, least);
      if (desks.length) plans.push({ desks, q: floor.q, spacing: whole });
    }
  }
  return plans.sort((left, right) => right.desks.length - left.desks.length).slice(0, keep);
}

/** Leaves out the blocks a removed desk broke into pieces too small to be a team. */
export function wholeBlocks(desks: DeskSpot[], least: number) {
  const sizes = new Map<number, number>();
  for (const desk of desks) sizes.set(desk.block, (sizes.get(desk.block) ?? 0) + 1);
  return desks.filter((desk) => sizes.get(desk.block)! >= least);
}
