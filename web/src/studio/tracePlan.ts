import { clamp } from "./catalog";
import { nextEntityId } from "./ids";
import { readImageLabels } from "./planLabels";
import { looksLikeScan, traceScan } from "./scanPlan";
import type { Shell } from "./shell";
import type { DoorSide, Entity, Underlay } from "./types";

type InkMap = { w: number; h: number; O: Uint8Array };
type RawStroke = { a: number; b: number; la: number; lb: number; c0: number; c1: number; u?: number };
type WallStroke = { a: number; b: number; c: number; t: number; h?: number; B?: number };
type Opening = { h: number; c: number; a: number; b: number };

function blank(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function inkMap(canvas: HTMLCanvasElement): InkMap {
  const w = canvas.width;
  const h = canvas.height;
  const data = canvas.getContext("2d")!.getImageData(0, 0, w, h).data;
  const L = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0; i < w * h; i += 1) {
    L[i] = ((data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10) | 0;
    hist[L[i]] += 1;
  }
  let seen = 0;
  let median = 0;
  while ((seen += hist[median]) < (w * h) / 2) median += 1;
  if (median < 128) {
    for (let i = 0; i < w * h; i += 1) L[i] = 255 - L[i];
  }
  const z = 64;
  const O = new Uint8Array(w * h);
  for (let by = 0; by < h; by += z) {
    for (let bx = 0; bx < w; bx += z) {
      const H = new Uint32Array(256);
      const x1 = Math.min(w, bx + z);
      const y1 = Math.min(h, by + z);
      for (let y = by; y < y1; y += 1) {
        for (let x = bx; x < x1; x += 1) H[L[y * w + x]] += 1;
      }
      let n = (x1 - bx) * (y1 - by) * 0.2;
      let bg = 255;
      while (bg > 0 && (n -= H[bg]) > 0) bg -= 1;
      bg = Math.max(bg, median < 128 ? 150 : 120);
      const threshold = bg - Math.max(38, bg * 0.24);
      for (let y = by; y < y1; y += 1) {
        for (let x = bx; x < x1; x += 1) {
          if (L[y * w + x] < threshold) O[y * w + x] = 1;
        }
      }
    }
  }
  return { w, h, O };
}

function strokes(map: InkMap, vertical: boolean, min: number, maxT: number) {
  const N = vertical ? map.w : map.h;
  const M2 = vertical ? map.h : map.w;
  const at = vertical ? (c: number, p: number) => map.O[p * map.w + c] : (c: number, p: number) => map.O[c * map.w + p];
  const done: RawStroke[] = [];
  let active: RawStroke[] = [];
  for (let c = 0; c <= N; c += 1) {
    const runs: Array<[number, number] & { u?: number }> = [];
    if (c < N) {
      let start = -1;
      let last = -9;
      for (let p = 0; p <= M2; p += 1) {
        if (p < M2 && at(c, p)) {
          if (start < 0) start = p;
          last = p;
        } else if (start >= 0 && (p - last > 2 || p === M2)) {
          if (last - start + 1 >= min) runs.push([start, last + 1]);
          start = -1;
        }
      }
    }
    const next: RawStroke[] = [];
    for (const stroke of active) {
      let hit: (typeof runs)[number] | null = null;
      for (const run of runs) {
        if (!run.u && Math.min(run[1], stroke.lb) - Math.max(run[0], stroke.la) > 0.7 * Math.max(run[1] - run[0], stroke.lb - stroke.la)) {
          hit = run;
          break;
        }
      }
      if (hit) {
        hit.u = 1;
        stroke.la = hit[0];
        stroke.lb = hit[1];
        stroke.a = Math.min(stroke.a, stroke.la);
        stroke.b = Math.max(stroke.b, stroke.lb);
        stroke.c1 = c + 1;
        next.push(stroke);
      } else {
        done.push(stroke);
      }
    }
    for (const run of runs) {
      if (!run.u) next.push({ a: run[0], b: run[1], la: run[0], lb: run[1], c0: c, c1: c + 1 });
    }
    active = next;
  }
  return done.filter((stroke) => stroke.c1 - stroke.c0 <= maxT);
}

function mergeW(list: WallStroke[], join: number, near: number) {
  const walls = list.map((item) => ({ ...item }));
  for (let again = true; again; ) {
    again = false;
    walls.sort((left, right) => left.a - right.a);
    for (let i = 0; i < walls.length; i += 1) {
      for (let j = i + 1; j < walls.length; j += 1) {
        const left = walls[i];
        const right = walls[j];
        if (Math.abs(left.c - right.c) <= near && right.a <= left.b + join && left.a <= right.b + join) {
          const lp = left.b - left.a;
          const lq = right.b - right.a;
          left.c = (left.c * lp + right.c * lq) / (lp + lq);
          left.t = Math.max(left.t, right.t);
          left.a = Math.min(left.a, right.a);
          left.b = Math.max(left.b, right.b);
          walls.splice(j, 1);
          j -= 1;
          again = true;
        }
      }
    }
  }
  return walls;
}

function wallsFrom(source: RawStroke[], thin: number, gapMin: number, gapMax: number, join: number) {
  const thick: WallStroke[] = [];
  const thinStrokes: WallStroke[] = [];
  for (const stroke of source) {
    const t = stroke.c1 - stroke.c0;
    (t > thin ? thick : thinStrokes).push({ a: stroke.a, b: stroke.b, c: (stroke.c0 + stroke.c1) / 2, t });
  }
  thinStrokes.sort((left, right) => left.c - right.c);
  for (let i = 0; i < thinStrokes.length; i += 1) {
    for (let j = i + 1; j < thinStrokes.length && thinStrokes[j].c - thinStrokes[i].c <= gapMax; j += 1) {
      const left = thinStrokes[i];
      const right = thinStrokes[j];
      const gap = right.c - left.c;
      const a = Math.max(left.a, right.a);
      const b = Math.min(left.b, right.b);
      if (gap >= gapMin && b - a > 0.7 * Math.min(left.b - left.a, right.b - right.a)) {
        thick.push({ a, b, c: (left.c + right.c) / 2, t: gap });
      }
    }
  }
  return { W: mergeW(thick, join, gapMax * 0.6), T: thinStrokes };
}

function groups(horizontal: WallStroke[], vertical: WallStroke[], tol: number, gap: number) {
  const items = [...horizontal.map((item) => ({ ...item, h: 1 })), ...vertical.map((item) => ({ ...item, h: 0 }))];
  const parent = items.map((_, index) => index);
  const find = (index: number): number => (parent[index] === index ? index : (parent[index] = find(parent[index])));
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const left = items[i];
      const right = items[j];
      const ok =
        left.h !== right.h
          ? left.c > right.a - tol && left.c < right.b + tol && right.c > left.a - tol && right.c < left.b + tol
          : Math.abs(left.c - right.c) < tol * 0.7 && Math.max(left.a, right.a) - Math.min(left.b, right.b) < gap;
      if (ok) parent[find(i)] = find(j);
    }
  }
  const grouped: Record<number, typeof items> = {};
  items.forEach((item, index) => {
    (grouped[find(index)] ??= []).push(item);
  });
  return Object.values(grouped);
}

function metres(list: RawStroke[] | WallStroke[], scale: number): WallStroke[] {
  return list.map((item) => ({
    a: item.a / scale,
    b: item.b / scale,
    c: "c" in item ? item.c / scale : ((item.c0 + item.c1) / 2) / scale,
    t: "t" in item ? item.t / scale : (item.c1 - item.c0) / scale,
  }));
}

function trace1(canvas: HTMLCanvasElement, W: number, D: number, single: boolean) {
  const scale = canvas.width / W;
  const ink = inkMap(canvas);
  const run = (vertical: boolean) => strokes(ink, Boolean(vertical), Math.max(12, 0.4 * scale), 0.55 * scale);
  const thin = Math.max(3.2, 0.075 * scale);
  const edge = (stroke: WallStroke, N: number) => stroke.c > 0.38 && stroke.c < N - 0.38;
  const h0 = wallsFrom(run(false), thin, Math.max(2.5, 0.045 * scale), 0.36 * scale, 0.3 * scale);
  const v0 = wallsFrom(run(true), thin, Math.max(2.5, 0.045 * scale), 0.36 * scale, 0.3 * scale);

  const link = (horizontal: WallStroke[], vertical: WallStroke[]) => {
    horizontal = horizontal.filter((stroke) => edge(stroke, D)).map((stroke) => ({ ...stroke, h: 1 }));
    vertical = vertical.filter((stroke) => edge(stroke, W)).map((stroke) => ({ ...stroke, h: 0 }));
    const borderH: WallStroke[] = [
      { a: 0, b: W, c: 0, t: 0, B: 1, h: 1 },
      { a: 0, b: W, c: D, t: 0, B: 1, h: 1 },
    ];
    const borderV: WallStroke[] = [
      { a: 0, b: D, c: 0, t: 0, B: 1, h: 0 },
      { a: 0, b: D, c: W, t: 0, B: 1, h: 0 },
    ];
    let keep: WallStroke[] = [];
    for (const group of groups([...horizontal, ...borderH], [...vertical, ...borderV], 0.32, 1.7)) {
      const real = group.filter((stroke) => !stroke.B);
      if (!real.length) continue;
      const xs = real.flatMap((stroke) => (stroke.h ? [stroke.a, stroke.b] : [stroke.c]));
      const ys = real.flatMap((stroke) => (stroke.h ? [stroke.c] : [stroke.a, stroke.b]));
      if (real.length < group.length || (real.length > 3 && Math.max(...xs) - Math.min(...xs) > 1.8 && Math.max(...ys) - Math.min(...ys) > 1.8)) {
        keep.push(...real);
      }
    }
    for (let pass = 0; pass < 3; pass += 1) {
      keep = keep.filter((stroke) => {
        if (stroke.b - stroke.a >= 1.1) return true;
        const connected = (position: number) =>
          (stroke.h ? position < 0.35 || position > W - 0.35 : position < 0.35 || position > D - 0.35) ||
          keep.some((other) => other !== stroke && other.h !== stroke.h && Math.abs(other.c - position) < 0.32 && stroke.c > other.a - 0.32 && stroke.c < other.b + 0.32);
        const stacked = keep.some(
          (other) => other !== stroke && other.h === stroke.h && Math.abs(other.c - stroke.c) < 0.2 && Math.max(other.a, stroke.a) - Math.min(other.b, stroke.b) < 1.7,
        );
        return (connected(stroke.a) && connected(stroke.b)) || (stacked && (connected(stroke.a) || connected(stroke.b)));
      });
    }
    return keep;
  };

  let walls = link(metres(h0.W, scale), metres(v0.W, scale));
  const length = (list: WallStroke[]) => list.reduce((sum, stroke) => sum + stroke.b - stroke.a, 0);
  if (single || length(walls) < 0.12 * (W + D)) {
    const one = (list: WallStroke[]) => mergeW(metres(list, scale).filter((stroke) => stroke.b - stroke.a > 0.6), 0.3, 0.12);
    const fallback = link(one(h0.T), one(v0.T));
    if (single || length(fallback) > length(walls)) walls = fallback;
  }

  for (const stroke of walls) {
    const limit = stroke.h ? W : D;
    const candidates = [0, limit, ...walls.filter((other) => other.h !== stroke.h && stroke.c > other.a - 0.35 && stroke.c < other.b + 0.35).map((other) => other.c)];
    for (const end of ["a", "b"] as const) {
      const nearest = candidates.reduce((best, value) => (Math.abs(value - stroke[end]) < Math.abs(best - stroke[end]) ? value : best));
      if (Math.abs(nearest - stroke[end]) < 0.36) stroke[end] = nearest;
    }
  }
  walls = walls.filter((stroke) => stroke.b - stroke.a > 0.3);

  const openings: Opening[] = [];
  for (const stroke of walls) {
    for (const [end, sign] of [
      ["a", -1],
      ["b", 1],
    ] as const) {
      const position = stroke[end];
      let best = 1.75;
      let found: number | null = null;
      for (const other of walls) {
        if (other === stroke) continue;
        const target =
          other.h === stroke.h
            ? Math.abs(other.c - stroke.c) < 0.22
              ? sign > 0
                ? other.a
                : other.b
              : null
            : stroke.c > other.a - 0.3 && stroke.c < other.b + 0.3
              ? other.c
              : null;
        if (target == null) continue;
        const gap = sign * (target - position);
        if (gap > 0.01 && gap < best) {
          best = gap;
          found = target;
        }
      }
      const limit = stroke.h ? W : D;
      const edgeGap = sign > 0 ? limit - position : position;
      if (edgeGap > 0.01 && edgeGap < best) {
        best = edgeGap;
        found = sign > 0 ? limit : 0;
      }
      if (found != null && best > 0.4) openings.push({ h: stroke.h ?? 0, c: stroke.c, a: Math.min(position, found), b: Math.max(position, found) });
    }
  }

  const grid = 0.1;
  const nx = Math.ceil(W / grid);
  const ny = Math.ceil(D / grid);
  const cells = new Int32Array(nx * ny);
  for (const stroke of [...walls, ...openings]) {
    const start = Math.max(0, Math.floor(stroke.a / grid));
    const stop = Math.min(stroke.h ? nx : ny, Math.ceil(stroke.b / grid) + 1);
    const index = clamp(Math.floor(stroke.c / grid), 0, (stroke.h ? ny : nx) - 1);
    for (let i = start; i < stop; i += 1) cells[stroke.h ? index * nx + i : i * nx + index] = -1;
  }

  const regions: Array<{ id: number; n: number; x0: number; x1: number; y0: number; y1: number }> = [];
  for (let start = 0; start < cells.length; start += 1) {
    if (cells[start]) continue;
    const id = regions.length + 1;
    const queue = [start];
    cells[start] = id;
    let x0 = nx;
    let x1 = 0;
    let y0 = ny;
    let y1 = 0;
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const cell = queue[cursor];
      const x = cell % nx;
      const y = (cell - x) / nx;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
      if (x && !cells[cell - 1]) {
        cells[cell - 1] = id;
        queue.push(cell - 1);
      }
      if (x < nx - 1 && !cells[cell + 1]) {
        cells[cell + 1] = id;
        queue.push(cell + 1);
      }
      if (y && !cells[cell - nx]) {
        cells[cell - nx] = id;
        queue.push(cell - nx);
      }
      if (y < ny - 1 && !cells[cell + nx]) {
        cells[cell + nx] = id;
        queue.push(cell + nx);
      }
    }
    regions.push({ id, n: queue.length, x0, x1, y0, y1 });
  }

  const largest = regions.reduce((best, region) => (region.n > best.n ? region : best), { n: 0, id: 0, x0: 0, x1: 0, y0: 0, y1: 0 });
  const round2 = (value: number) => Math.round(value * 100) / 100;
  const entities: Entity[] = [];
  const edges: Array<[number, number, number, number]> = [];

  for (const region of regions.sort((left, right) => left.y0 - right.y0 || left.x0 - right.x0)) {
    const boxW = region.x1 - region.x0;
    const boxH = region.y1 - region.y0;
    const area = region.n * grid * grid;
    if (area < 1.2 || area > W * D * 0.98 || boxW * grid < 0.8 || boxH * grid < 0.8 || region.n < 0.84 * boxW * boxH) continue;
    const snap = (value: number, horizontal: number, a: number, b: number, limit: number) => {
      let nearest = value;
      let best = 0.4;
      for (const wall of [{ c: 0, a: 0, b: 1e9 }, { c: limit, a: 0, b: 1e9 }, ...walls.filter((item) => item.h === horizontal)]) {
        if (Math.abs(wall.c - value) < best && Math.min(wall.b, b) - Math.max(wall.a, a) > 0.15 * (b - a)) {
          best = Math.abs(wall.c - value);
          nearest = wall.c;
        }
      }
      return round2(nearest);
    };
    const X0 = region.x0 * grid;
    const X1 = region.x1 * grid;
    const Y0 = region.y0 * grid;
    const Y1 = region.y1 * grid;
    const x = snap(X0, 0, Y0, Y1, W);
    const x2 = snap(X1, 0, Y0, Y1, W);
    const y = snap(Y0, 1, X0, X1, D);
    const y2 = snap(Y1, 1, X0, X1, D);
    if (x2 - x < 0.8 || y2 - y < 0.8) continue;
    const sides: Record<DoorSide, [number, number, number, number]> = {
      n: [1, y, x, x2],
      s: [1, y2, x, x2],
      w: [0, x, y, y2],
      e: [0, x2, y, y2],
    };
    const outside = (side: keyof typeof sides) => sides[side][1] < 0.05 || sides[side][1] > (sides[side][0] ? D : W) - 0.05;
    let door: DoorSide | null = null;
    let dp = 0.8;
    let best = 9;
    for (const side of Object.keys(sides) as DoorSide[]) {
      const [h, c, a, b] = sides[side];
      if (outside(side)) continue;
      for (const opening of openings) {
        if (opening.h === h && Math.abs(opening.c - c) < 0.25 && (opening.a + opening.b) / 2 > a && (opening.a + opening.b) / 2 < b) {
          const score = Math.abs(opening.b - opening.a - 0.9);
          if (score < best) {
            best = score;
            door = side;
            dp = ((opening.a + opening.b) / 2 - a) / (b - a);
          }
        }
      }
    }
    if (!door) {
      const inner = (Object.keys(sides) as DoorSide[]).filter((side) => !outside(side));
      const facesOpen = (side: DoorSide) => {
        const [h, c, a, b] = sides[side];
        const mid = (a + b) / 2;
        const offset = c + (side === "n" || side === "w" ? -0.45 : 0.45);
        const X = Math.floor((h ? mid : offset) / grid);
        const Y = Math.floor((h ? offset : mid) / grid);
        return cells[Y * nx + X] === largest.id;
      };
      door = inner.find(facesOpen) || inner[0] || "s";
    }
    const span = door === "n" || door === "s" ? x2 - x : y2 - y;
    dp = span > 1.1 ? clamp(dp, 0.5 / span, 1 - 0.5 / span) : 0.5;
    for (const side of Object.keys(sides) as DoorSide[]) edges.push(sides[side]);
    entities.push({
      id: nextEntityId(),
      k: "other",
      x: (x + x2) / 2,
      y: (y + y2) / 2,
      r: 0,
      w: round2(x2 - x),
      d: round2(y2 - y),
      door,
      dp: Math.round(dp * 1000) / 1000,
      wall: "solid",
      name: `Room ${entities.filter((item) => item.k === "other").length + 1}`,
    });
  }

  const rooms = entities.length;
  let wallsAdded = 0;
  for (const stroke of walls) {
    let parts: Array<[number, number]> = [[stroke.a, stroke.b]];
    for (const [h, c, a, b] of edges) {
      if (Boolean(h) !== Boolean(stroke.h) || Math.abs(c - stroke.c) >= 0.25) continue;
      parts = parts.flatMap(([p, q]): Array<[number, number]> =>
        b <= p || a >= q
          ? [[p, q]]
          : ([[p, Math.min(q, a)], [Math.max(p, b), q]] as Array<[number, number]>).filter((item) => item[1] - item[0] > 0.01),
      );
    }
    for (const [start, stop] of parts) {
      if (stop - start <= 0.35) continue;
      wallsAdded += 1;
      entities.push({
        id: nextEntityId(),
        k: "psolid",
        x: round2(stroke.h ? (start + stop) / 2 : stroke.c),
        y: round2(stroke.h ? stroke.c : (start + stop) / 2),
        r: stroke.h ? 0 : 1,
        len: round2(stop - start),
      });
    }
  }

  if (!rooms && walls.length) {
    const inset = 0.18;
    entities.unshift({
      id: nextEntityId(),
      k: "other",
      x: round2(W / 2),
      y: round2(D / 2),
      r: 0,
      w: round2(Math.max(0.8, W - inset * 2)),
      d: round2(Math.max(0.8, D - inset * 2)),
      door: "s",
      wall: "open",
      name: "Open floor",
    });
    return { entities, rooms: 1, walls: wallsAdded };
  }

  return { entities, rooms, walls: wallsAdded };
}

function cadLike(canvas: HTMLCanvasElement) {
  const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  let white = 0;
  let dark = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 16) {
    const lum = (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
    if (lum > 220) white += 1;
    if (lum < 110) dark += 1;
    n += 1;
  }
  return n > 0 && white / n >= 0.62 && dark / n >= 0.01;
}

function dilate(mask: Uint8Array, w: number, h: number, radius: number) {
  const horizontal = new Uint8Array(mask.length);
  for (let y = 0; y < h; y += 1) {
    let run = 0;
    for (let x = 0; x < w; x += 1) {
      if (mask[y * w + x]) run = radius + 1;
      if (run) {
        horizontal[y * w + x] = 1;
        run -= 1;
      }
    }
    run = 0;
    for (let x = w - 1; x >= 0; x -= 1) {
      if (mask[y * w + x]) run = radius + 1;
      if (run) {
        horizontal[y * w + x] = 1;
        run -= 1;
      }
    }
  }
  const out = new Uint8Array(mask.length);
  for (let x = 0; x < w; x += 1) {
    let run = 0;
    for (let y = 0; y < h; y += 1) {
      if (horizontal[y * w + x]) run = radius + 1;
      if (run) {
        out[y * w + x] = 1;
        run -= 1;
      }
    }
    run = 0;
    for (let y = h - 1; y >= 0; y -= 1) {
      if (horizontal[y * w + x]) run = radius + 1;
      if (run) {
        out[y * w + x] = 1;
        run -= 1;
      }
    }
  }
  return out;
}

function erode(mask: Uint8Array, w: number, h: number, radius: number) {
  const inverted = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i += 1) inverted[i] = mask[i] ? 0 : 1;
  const grown = dilate(inverted, w, h, radius);
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i += 1) out[i] = grown[i] ? 0 : 1;
  return out;
}

function wallMask(canvas: HTMLCanvasElement, radius = 2, closeDoors = false) {
  const ink = inkMap(canvas);
  const w = ink.w;
  const h = ink.h;
  const data = canvas.getContext("2d")!.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const lum = (r * 3 + g * 6 + b) / 10;
    if (lum < 196 || ink.O[i]) mask[i] = 1;
  }
  const closed = closeDoors ? erode(dilate(mask, w, h, radius), w, h, Math.max(2, radius - 2)) : dilate(mask, w, h, Math.max(2, radius));
  return { w, h, closed };
}

function traceInterior(canvas: HTMLCanvasElement, W: number, D: number) {
  const cad = cadLike(canvas);
  const scale = canvas.width / Math.max(W, 0.001);
  const { w, h, closed } = wallMask(canvas, cad ? Math.max(5, Math.round(0.5 * scale)) : 2, cad);
  const fill = cad ? 0.28 : 0.72;
  const mark = new Int32Array(w * h);
  const flood = (start: number, id: number, blocked: (index: number) => boolean) => {
    const queue = [start];
    mark[start] = id;
    let n = 0;
    let x0 = w;
    let x1 = 0;
    let y0 = h;
    let y1 = 0;
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const cell = queue[cursor];
      const x = cell % w;
      const y = (cell - x) / w;
      n += 1;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
      const next = [cell - 1, cell + 1, cell - w, cell + w];
      const ok = [x > 0, x < w - 1, y > 0, y < h - 1];
      for (let i = 0; i < 4; i += 1) {
        if (!ok[i] || mark[next[i]] || blocked(next[i])) continue;
        mark[next[i]] = id;
        queue.push(next[i]);
      }
    }
    return { n, x0, x1, y0, y1 };
  };
  for (let x = 0; x < w; x += 1) {
    if (!closed[x] && !mark[x]) flood(x, -1, (index) => Boolean(closed[index]));
    const bottom = (h - 1) * w + x;
    if (!closed[bottom] && !mark[bottom]) flood(bottom, -1, (index) => Boolean(closed[index]));
  }
  for (let y = 0; y < h; y += 1) {
    const left = y * w;
    const right = left + w - 1;
    if (!closed[left] && !mark[left]) flood(left, -1, (index) => Boolean(closed[index]));
    if (!closed[right] && !mark[right]) flood(right, -1, (index) => Boolean(closed[index]));
  }
  const scaleX = w / Math.max(W, 0.001);
  const scaleY = h / Math.max(D, 0.001);
  const round2 = (value: number) => Math.round(value * 100) / 100;
  const entities: Entity[] = [];
  let id = 1;
  for (let start = 0; start < mark.length; start += 1) {
    if (mark[start] || closed[start]) continue;
    const region = flood(start, id, (index) => Boolean(closed[index]) || mark[index] === -1);
    id += 1;
    const area = region.n / (scaleX * scaleY);
    const boxW = (region.x1 - region.x0) / scaleX;
    const boxH = (region.y1 - region.y0) / scaleY;
    if (area < 1.2 || area > W * D * 0.98 || boxW < 0.8 || boxH < 0.8) continue;
    if (region.n < fill * (region.x1 - region.x0) * (region.y1 - region.y0)) continue;
    const x = round2(region.x0 / scaleX);
    const y = round2(region.y0 / scaleY);
    const rw = round2(boxW);
    const rd = round2(boxH);
    entities.push({
      id: nextEntityId(),
      k: "other",
      x: round2(x + rw / 2),
      y: round2(y + rd / 2),
      r: 0,
      w: rw,
      d: rd,
      door: y + rd > D * 0.55 ? "n" : "s",
      wall: area > W * D * 0.42 ? "open" : "solid",
      name: `Room ${entities.length + 1}`,
    });
  }
  return { entities, rooms: entities.length, walls: 0 };
}

export function tracePlan(canvas: HTMLCanvasElement, W: number, D: number) {
  if (looksLikeScan(canvas)) {
    const scanned = traceScan(canvas, W, D);
    const broadRooms = scanned.entities.filter((entity) => (entity.w || 0) >= 6 && (entity.d || 0) >= 6);
    if (scanned.rooms >= 4 && broadRooms.length >= 3) {
      scanned.entities.filter((entity) => entity.w && entity.d).forEach((room, index) => {
        if (!room.name || room.name === "Room") room.name = `Room ${index + 1}`;
      });
      if (scanned.walls >= 8 && scanned.walls < 90) return scanned;
      const fallback = trace1(canvas, W, D, false);
      const classicWalls = fallback.entities.filter((entity) => entity.k === "psolid" || entity.k === "pglass");
      const walls = classicWalls.length >= 8 && classicWalls.length <= 120 ? classicWalls : scanned.entities.filter((entity) => entity.k === "psolid" || entity.k === "pglass");
      return { entities: [...scanned.entities.filter((entity) => entity.w && entity.d), ...walls], rooms: scanned.rooms, walls: walls.length };
    }
  }
  const interior = traceInterior(canvas, W, D);
  const first = trace1(canvas, W, D, false);
  const traced = first.rooms ? first : trace1(canvas, W, D, true);
  const walls = traced.rooms || traced.walls > first.walls ? traced : first;
  const interiorRooms = interior.entities.filter((entity) => (entity.w || 0) >= 1.6 && (entity.d || 0) >= 1.6);
  const wallRooms = walls.entities.filter((entity) => (entity.w || 0) >= 1.6 && (entity.d || 0) >= 1.6);
  const slivers = interior.rooms - interiorRooms.length;
  const giantWallRoom = wallRooms.some((room) => (room.w || 0) * (room.d || 0) > 0.45 * W * D);
  if (cadLike(canvas) && interiorRooms.length >= 4 && (giantWallRoom || interiorRooms.length >= wallRooms.length + 4)) {
    return { entities: interiorRooms, rooms: interiorRooms.length, walls: 0 };
  }
  if (interiorRooms.length >= 2 && slivers <= 3 && interiorRooms.length >= wallRooms.length) {
    return { entities: interiorRooms, rooms: interiorRooms.length, walls: 0 };
  }
  if (wallRooms.length) {
    const kept = walls.entities.filter((entity) => !(entity.w && entity.d) || ((entity.w || 0) >= 1.6 && (entity.d || 0) >= 1.6));
    return { entities: kept, rooms: wallRooms.length, walls: kept.filter((entity) => entity.k === "psolid" || entity.k === "pglass").length };
  }
  return interiorRooms.length ? { entities: interiorRooms, rooms: interiorRooms.length, walls: 0 } : walls;
}

function occupancy(map: InkMap) {
  const rows = new Float64Array(map.h);
  const cols = new Float64Array(map.w);
  for (let y = 0; y < map.h; y += 1) {
    for (let x = 0; x < map.w; x += 1) {
      if (!map.O[y * map.w + x]) continue;
      rows[y] += 1;
      cols[x] += 1;
    }
  }
  return { rows, cols };
}

function trimBand(counts: Float64Array, start: number, end: number, minInk: number, fromEnd: boolean) {
  const quiet = minInk * 0.45;
  const step = fromEnd ? -1 : 1;
  let cursor = fromEnd ? end : start;
  const past = (index: number) => (fromEnd ? index > start : index < end);
  while (past(cursor) && counts[cursor] < quiet) cursor += step;
  const bandEdge = cursor;
  while (past(cursor) && counts[cursor] >= quiet) cursor += step;
  const band = Math.abs(bandEdge - cursor);
  let gap = 0;
  while (past(cursor) && counts[cursor] < quiet) {
    gap += 1;
    cursor += step;
  }
  const body = fromEnd ? cursor - start : end - cursor;
  if (gap >= 5 && band > 0 && band <= Math.max(18, body * 0.16) && band < (end - start) * 0.14) return cursor;
  return fromEnd ? end : start;
}

function inkCrop(map: InkMap): [number, number, number, number] | null {
  const { rows, cols } = occupancy(map);
  const rowMin = Math.max(5, map.w * 0.018);
  const colMin = Math.max(5, map.h * 0.018);
  let top = 0;
  let bottom = map.h - 1;
  let left = 0;
  let right = map.w - 1;
  while (top < map.h && rows[top] < rowMin) top += 1;
  while (bottom > top && rows[bottom] < rowMin) bottom -= 1;
  while (left < map.w && cols[left] < colMin) left += 1;
  while (right > left && cols[right] < colMin) right -= 1;
  if (right - left < 20 || bottom - top < 20) return null;
  top = Math.max(0, trimBand(rows, top, bottom, rowMin, false) - 2);
  left = Math.max(0, left - 2);
  bottom = Math.min(map.h - 1, trimBand(rows, top, bottom, rowMin, true) + 2);
  right = Math.min(map.w - 1, right + 2);
  if (right - left < 20 || bottom - top < 20) return null;
  return [left, top, right - left + 1, bottom - top + 1];
}

function sheetFrame(box: [number, number, number, number], imageW: number, imageH: number) {
  return box[0] < imageW * 0.05 && box[1] < imageH * 0.05 && box[0] + box[2] > imageW * 0.95 && box[1] + box[3] > imageH * 0.95;
}

function coversPlate(box: [number, number, number, number], plate: [number, number, number, number] | null, imageW: number, imageH: number) {
  const area = box[2] * box[3];
  if (sheetFrame(box, imageW, imageH) || area < imageW * imageH * 0.12) return false;
  if (!plate || sheetFrame(plate, imageW, imageH)) return box[2] > imageW * 0.35 && box[3] > imageH * 0.28;
  return box[2] >= plate[2] * 0.62 && box[3] >= plate[3] * 0.62 && area >= plate[2] * plate[3] * 0.45;
}

function padCrop(box: [number, number, number, number], width: number, height: number, pad = 2): [number, number, number, number] {
  const x = Math.max(0, box[0] - pad);
  const y = Math.max(0, box[1] - pad);
  return [x, y, Math.min(width - x, box[2] + pad * 2), Math.min(height - y, box[3] + pad * 2)];
}

export function guessCropFromCanvas(canvas: HTMLCanvasElement) {
  const ink = inkMap(canvas);
  const plate = inkCrop(ink);
  const span = Math.max(ink.w, ink.h);
  const unit = span / 2400;
  const join = span * 0.012;
  const horizontal = strokes(ink, false, 45 * unit, Math.max(8, 34 * unit)).filter((stroke) => stroke.c0 > ink.h * 0.025 && stroke.c0 < ink.h * 0.975);
  const vertical = strokes(ink, true, 45 * unit, Math.max(8, 34 * unit)).filter((stroke) => stroke.c0 > ink.w * 0.025 && stroke.c0 < ink.w * 0.975);
  const thin = Math.max(3.2, 4.5 * unit);
  const pick = (horiz: WallStroke[], vert: WallStroke[]) => {
    let best: [number, number, number, number] | null = null;
    let bestArea = 0;
    for (const group of groups(horiz, vert, 16 * unit, 95 * unit)) {
      const wallsH = group.filter((stroke) => stroke.h);
      const wallsV = group.filter((stroke) => !stroke.h);
      if (wallsH.length < 2 || wallsV.length < 2) continue;
      const edge = (list: typeof wallsH, sign: number) => {
        const wall = list.reduce((current, stroke) => (sign * stroke.c < sign * current.c ? stroke : current));
        return wall.c - (sign * wall.t) / 2;
      };
      const x0 = edge(wallsV, 1);
      const x1 = edge(wallsV, -1);
      const y0 = edge(wallsH, 1);
      const y1 = edge(wallsH, -1);
      const box: [number, number, number, number] = [x0, y0, x1 - x0, y1 - y0];
      const area = box[2] * box[3];
      if (area <= bestArea || !coversPlate(box, plate, ink.w, ink.h)) continue;
      bestArea = area;
      best = box;
    }
    return best;
  };
  const horizWalls = wallsFrom(horizontal, thin, Math.max(2, 3.5 * unit), 16 * unit, join);
  const vertWalls = wallsFrom(vertical, thin, Math.max(2, 3.5 * unit), 16 * unit, join);
  const walls = pick(horizWalls.W, vertWalls.W) || pick(mergeW(horizWalls.T, join, 2), mergeW(vertWalls.T, join, 2));
  if (walls && !sheetFrame(walls, ink.w, ink.h)) return padCrop(walls, ink.w, ink.h, 1);
  const framed = Boolean(plate && sheetFrame(plate, ink.w, ink.h));
  const inner = framed ? tightenToLongWalls([ink.w * 0.06, ink.h * 0.06, ink.w * 0.88, ink.h * 0.88], horizWalls, vertWalls) : null;
  const chosen = inner && !sheetFrame(inner, ink.w, ink.h) ? inner : plate && !framed ? plate : inner;
  return chosen ? padCrop(chosen, ink.w, ink.h, chosen === plate ? 2 : 1) : null;
}

function tightenToLongWalls(
  plate: [number, number, number, number] | null,
  horiz: { W: WallStroke[]; T: WallStroke[] },
  vert: { W: WallStroke[]; T: WallStroke[] },
) {
  if (!plate) return null;
  const [x, y, w, h] = plate;
  const inside = (stroke: WallStroke, horizontal: boolean) =>
    horizontal
      ? stroke.c >= y - 4 && stroke.c <= y + h + 4 && stroke.b - stroke.a >= w * 0.55
      : stroke.c >= x - 4 && stroke.c <= x + w + 4 && stroke.b - stroke.a >= h * 0.55;
  const horizontals = [...horiz.W, ...horiz.T].filter((stroke) => inside(stroke, true));
  const verticals = [...vert.W, ...vert.T].filter((stroke) => inside(stroke, false));
  if (horizontals.length < 2 || verticals.length < 2) return plate;
  const top = Math.min(...horizontals.map((stroke) => stroke.c - stroke.t / 2));
  const bottom = Math.max(...horizontals.map((stroke) => stroke.c + stroke.t / 2));
  const left = Math.min(...verticals.map((stroke) => stroke.c - stroke.t / 2));
  const right = Math.max(...verticals.map((stroke) => stroke.c + stroke.t / 2));
  if (right - left < w * 0.62 || bottom - top < h * 0.62) return plate;
  return [left, top, right - left, bottom - top] as [number, number, number, number];
}

export async function guessFloorCrop(src: string, width: number, height: number) {
  try {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = blank(width, height);
    canvas.getContext("2d")!.drawImage(image, 0, 0, width, height);
    return guessCropFromCanvas(canvas) ?? (await inkBounds(src, width, height));
  } catch {
    return inkBounds(src, width, height);
  }
}

export async function inkBounds(src: string, width: number, height: number) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const scale = Math.min(1, 360 / Math.max(width, height));
  const canvas = blank(width * scale, height * scale);
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const light = (index: number) => (data[index * 4] + data[index * 4 + 1] + data[index * 4 + 2]) / 3;
  const background =
    (light(canvas.width + 1) + light(2 * canvas.width - 2) + light((canvas.height - 2) * canvas.width + 1) + light((canvas.height - 1) * canvas.width - 2)) / 4;
  let left = canvas.width;
  let top = canvas.height;
  let right = 0;
  let bottom = 0;
  for (let y = 1; y < canvas.height - 1; y += 1) {
    for (let x = 1; x < canvas.width - 1; x += 1) {
      if (Math.abs(light(y * canvas.width + x) - background) > 45) {
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
      }
    }
  }
  if (right - left > 20 && bottom - top > 20) {
    const box: [number, number, number, number] = [left / scale, top / scale, (right - left) / scale, (bottom - top) / scale];
    return padCrop(box, width, height);
  }
  return [width * 0.08, height * 0.08, width * 0.84, height * 0.84] as const;
}

export async function floorPicture(underlay: Underlay) {
  const image = new Image();
  image.src = underlay.src;
  await image.decode();
  const scale = image.naturalWidth / Math.max(underlay.w, 0.001);
  const canvas = blank(underlay.W * scale, underlay.D * scale);
  canvas.getContext("2d")!.drawImage(image, underlay.x * scale, underlay.y * scale, image.naturalWidth, image.naturalHeight);
  return canvas;
}

export async function convertUnderlay(underlay: Underlay): Promise<{ entities: Entity[]; rooms: number; walls: number; shell?: Shell | null }> {
  if (underlay.cad?.shell || underlay.cad?.paths.length) {
    const { roomsFromCad } = await import("./cadRooms");
    const vector = roomsFromCad(underlay.cad, underlay.W, underlay.D);
    if (vector.rooms) return vector;
  }
  const picture = await floorPicture(underlay);
  const traced = tracePlan(picture, underlay.W, underlay.D);
  const labels = underlay.labels?.length ? underlay.labels : await readImageLabels(underlay.src).catch(() => []);
  if (!labels.length) return traced;
  const { applyPlanLabels } = await import("./planLabels");
  let imageWidth = underlay.imageWidth || 0;
  let imageHeight = underlay.imageHeight || 0;
  if (!imageWidth || !imageHeight) {
    const image = new Image();
    image.src = underlay.src;
    await image.decode();
    imageWidth = image.naturalWidth || 1;
    imageHeight = image.naturalHeight || 1;
  }
  applyPlanLabels(traced.entities, labels, underlay, imageWidth, imageHeight);
  return traced;
}
