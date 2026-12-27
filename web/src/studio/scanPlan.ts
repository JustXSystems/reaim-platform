import { nextEntityId } from "./ids";
import type { Entity } from "./types";

type Mask = { w: number; h: number; data: Uint8Array };
type Region = { n: number; x0: number; x1: number; y0: number; y1: number; cells: number[] };

const round2 = (value: number) => Math.round(value * 100) / 100;

export function looksLikeScan(canvas: HTMLCanvasElement) {
  const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  let mid = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 16) {
    const lum = (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
    if (lum > 70 && lum < 210) mid += 1;
    n += 1;
  }
  return n > 0 && mid / n >= 0.06;
}

export function traceScan(canvas: HTMLCanvasElement, W: number, D: number) {
  const mask = cleanScanMask(canvas, W);
  const regions = enclosedRegions(mask);
  const rooms = keepOuterRooms(
    regions
      .flatMap((region) => roomsFromRegion(region, mask, W, D))
      .sort((left, right) => (right.w || 0) * (right.d || 0) - (left.w || 0) * (left.d || 0)),
  );
  const walls = wallsFromMask(mask, W, D);
  const entities = [...rooms, ...walls];
  return { entities, rooms: rooms.length, walls: walls.length };
}

function cleanScanMask(canvas: HTMLCanvasElement, W: number): Mask {
  const w = canvas.width;
  const h = canvas.height;
  const src = canvas.getContext("2d")!.getImageData(0, 0, w, h).data;
  let ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    const lum = (src[i * 4] * 3 + src[i * 4 + 1] * 6 + src[i * 4 + 2]) / 10;
    ink[i] = lum < 168 ? 1 : 0;
  }
  ink = morph(ink, w, h, 1, (n) => n >= 5);
  ink = morph(ink, w, h, 1, (n) => n >= 1);
  const keep = keepStructures(ink, w, h);
  const gap = Math.max(3, Math.round((0.7 * w) / Math.max(W, 1)));
  const sealed = closeAxisGaps(keep, w, h, gap);
  const door = Math.max(gap, Math.round((1.8 * w) / Math.max(W, 1)));
  const run = Math.max(gap, Math.round((1.1 * w) / Math.max(W, 1)));
  const doored = closeDoorGaps(sealed, w, h, door, run);
  const entry = Math.max(door, Math.round((Math.max(2.4, W * 0.18) * w) / Math.max(W, 1)));
  return { w, h, data: closePerimeterEntries(doored, w, h, entry) };
}

function morph(src: Uint8Array, w: number, h: number, rad: number, pred: (count: number) => boolean) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let n = 0;
      for (let oy = -rad; oy <= rad; oy += 1) {
        for (let ox = -rad; ox <= rad; ox += 1) {
          const nx = x + ox;
          const ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          n += src[ny * w + nx];
        }
      }
      out[y * w + x] = pred(n) ? 1 : 0;
    }
  }
  return out;
}

function keepStructures(ink: Uint8Array, w: number, h: number) {
  const seen = new Uint8Array(w * h);
  const keep = new Uint8Array(w * h);
  for (let start = 0; start < ink.length; start += 1) {
    if (!ink[start] || seen[start]) continue;
    const stack = [start];
    seen[start] = 1;
    const cells: number[] = [];
    let x0 = w;
    let x1 = 0;
    let y0 = h;
    let y1 = 0;
    while (stack.length) {
      const cell = stack.pop()!;
      cells.push(cell);
      const x = cell % w;
      const y = (cell - x) / w;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const next = ny * w + nx;
        if (!ink[next] || seen[next]) continue;
        seen[next] = 1;
        stack.push(next);
      }
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    const long = Math.max(bw, bh) >= Math.min(w, h) * 0.05;
    const column = cells.length >= 10 && cells.length <= 90 && Math.max(bw, bh) <= 10;
    if (long || column || cells.length > 80) for (const cell of cells) keep[cell] = 1;
  }
  return keep;
}

function closeAxisGaps(mask: Uint8Array, w: number, h: number, gap: number) {
  const out = new Uint8Array(mask);
  for (let y = 0; y < h; y += 1) {
    let x = 0;
    while (x < w) {
      while (x < w && !mask[y * w + x]) x += 1;
      while (x < w && mask[y * w + x]) x += 1;
      const gapStart = x;
      while (x < w && !mask[y * w + x]) x += 1;
      if (gapStart > 0 && gapStart < w && x < w && x - gapStart <= gap) {
        for (let i = gapStart; i < x; i += 1) out[y * w + i] = 1;
      }
    }
  }
  for (let x = 0; x < w; x += 1) {
    let y = 0;
    while (y < h) {
      while (y < h && !mask[y * w + x]) y += 1;
      while (y < h && mask[y * w + x]) y += 1;
      const gapStart = y;
      while (y < h && !mask[y * w + x]) y += 1;
      if (gapStart > 0 && gapStart < h && y < h && y - gapStart <= gap) {
        for (let i = gapStart; i < y; i += 1) out[i * w + x] = 1;
      }
    }
  }
  return out;
}

function closeDoorGaps(mask: Uint8Array, w: number, h: number, gap: number, run: number) {
  const out = new Uint8Array(mask);
  const close = (length: number, at: (index: number) => number, write: (index: number) => void) => {
    let i = 0;
    while (i < length) {
      while (i < length && !at(i)) i += 1;
      const runStart = i;
      while (i < length && at(i)) i += 1;
      const left = i - runStart;
      const gapStart = i;
      while (i < length && !at(i)) i += 1;
      const gapLen = i - gapStart;
      const rightStart = i;
      while (i < length && at(i)) i += 1;
      const right = i - rightStart;
      if (left >= run && right >= run && gapLen > 0 && gapLen <= gap) {
        for (let k = gapStart; k < gapStart + gapLen; k += 1) write(k);
      }
      i = rightStart;
    }
  };
  for (let y = 0; y < h; y += 1) close(w, (x) => mask[y * w + x], (x) => { out[y * w + x] = 1; });
  const next = new Uint8Array(out);
  for (let x = 0; x < w; x += 1) close(h, (y) => out[y * w + x], (y) => { next[y * w + x] = 1; });
  return next;
}

function keepOuterRooms(rooms: Entity[]) {
  return rooms.filter((room, index) => {
    const area = (room.w || 0) * (room.d || 0);
    const left = room.x - (room.w || 0) / 2;
    const right = room.x + (room.w || 0) / 2;
    const top = room.y - (room.d || 0) / 2;
    const bottom = room.y + (room.d || 0) / 2;
    return !rooms.some((other, otherIndex) => {
      if (otherIndex === index) return false;
      const otherArea = (other.w || 0) * (other.d || 0);
      if (otherArea < area * 1.35) return false;
      const nested =
        left >= other.x - (other.w || 0) / 2 - 0.25 &&
        right <= other.x + (other.w || 0) / 2 + 0.25 &&
        top >= other.y - (other.d || 0) / 2 - 0.25 &&
        bottom <= other.y + (other.d || 0) / 2 + 0.25;
      const similar = Math.abs(room.x - other.x) < 1.2 && Math.abs(room.y - other.y) < 1.2;
      return nested || (similar && overlapArea(room, other) > area * 0.72);
    });
  });
}

function overlapArea(left: Entity, right: Entity) {
  const x0 = Math.max(left.x - (left.w || 0) / 2, right.x - (right.w || 0) / 2);
  const x1 = Math.min(left.x + (left.w || 0) / 2, right.x + (right.w || 0) / 2);
  const y0 = Math.max(left.y - (left.d || 0) / 2, right.y - (right.d || 0) / 2);
  const y1 = Math.min(left.y + (left.d || 0) / 2, right.y + (right.d || 0) / 2);
  return Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
}

function closePerimeterEntries(mask: Uint8Array, w: number, h: number, gap: number) {
  const out = new Uint8Array(mask);
  let x0 = w;
  let x1 = 0;
  let y0 = h;
  let y1 = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (!mask[y * w + x]) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  if (x1 <= x0 || y1 <= y0) return out;
  const band = Math.max(4, Math.round(Math.min(w, h) * 0.03));
  const closeRow = (y: number) => {
    let x = x0;
    while (x <= x1) {
      while (x <= x1 && mask[y * w + x]) x += 1;
      const start = x;
      while (x <= x1 && !mask[y * w + x]) x += 1;
      if (start > x0 && x <= x1 && x - start <= gap && mask[y * w + start - 1]) {
        for (let i = start; i < x; i += 1) out[y * w + i] = 1;
      }
    }
  };
  const closeCol = (x: number) => {
    let y = y0;
    while (y <= y1) {
      while (y <= y1 && mask[y * w + x]) y += 1;
      const start = y;
      while (y <= y1 && !mask[y * w + x]) y += 1;
      if (start > y0 && y <= y1 && y - start <= gap && mask[(start - 1) * w + x]) {
        for (let i = start; i < y; i += 1) out[i * w + x] = 1;
      }
    }
  };
  for (let y = y0; y <= Math.min(h - 1, y0 + band); y += 1) closeRow(y);
  for (let y = Math.max(0, y1 - band); y <= y1; y += 1) closeRow(y);
  for (let x = x0; x <= Math.min(w - 1, x0 + band); x += 1) closeCol(x);
  for (let x = Math.max(0, x1 - band); x <= x1; x += 1) closeCol(x);
  return out;
}

function enclosedRegions(mask: Mask) {
  const { w, h, data } = mask;
  const mark = new Int32Array(w * h);
  const flood = (start: number, id: number, blocked: (index: number) => boolean) => {
    const queue = [start];
    const cells = [start];
    mark[start] = id;
    let x0 = w;
    let x1 = 0;
    let y0 = h;
    let y1 = 0;
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const cell = queue[cursor];
      const x = cell % w;
      const y = (cell - x) / w;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const next = ny * w + nx;
        if (mark[next] || blocked(next)) continue;
        mark[next] = id;
        queue.push(next);
        cells.push(next);
      }
    }
    return { n: queue.length, x0, x1, y0, y1, cells };
  };
  for (let x = 0; x < w; x += 1) {
    if (!data[x] && !mark[x]) flood(x, -1, (index) => Boolean(data[index]));
    const bottom = (h - 1) * w + x;
    if (!data[bottom] && !mark[bottom]) flood(bottom, -1, (index) => Boolean(data[index]));
  }
  for (let y = 0; y < h; y += 1) {
    if (!data[y * w] && !mark[y * w]) flood(y * w, -1, (index) => Boolean(data[index]));
    if (!data[y * w + w - 1] && !mark[y * w + w - 1]) flood(y * w + w - 1, -1, (index) => Boolean(data[index]));
  }
  const regions: Region[] = [];
  let id = 1;
  for (let start = 0; start < mark.length; start += 1) {
    if (mark[start] || data[start]) continue;
    regions.push(flood(start, id, (index) => Boolean(data[index]) || mark[index] === -1));
    id += 1;
  }
  return regions;
}

function roomsFromRegion(region: Region, mask: Mask, W: number, D: number): Entity[] {
  const scaleX = mask.w / Math.max(W, 0.001);
  const scaleY = mask.h / Math.max(D, 0.001);
  const fill = region.n / Math.max(1, (region.x1 - region.x0) * (region.y1 - region.y0));
  const rw = (region.x1 - region.x0) / scaleX;
  const rd = (region.y1 - region.y0) / scaleY;
  if (fill < 0.38 && rw > W * 0.45 && rd > D * 0.22) {
    const split = splitRegion(region, mask, W, D);
    if (split.length >= 2) return split;
  }
  const room = roomFromRegion(region, mask, W, D);
  return room ? [room] : [];
}

function splitRegion(region: Region, mask: Mask, W: number, D: number) {
  const merge = Math.max(8, Math.round(mask.h / Math.max(D, 1) * 1.1));
  const ys = wallCuts(mask, region.x0, region.x1, region.y0, region.y1, true, 0.42, merge);
  const rooms: Entity[] = [];
  for (let yi = 0; yi < ys.length - 1; yi += 1) {
    const xs = wallCuts(mask, region.x0, region.x1, ys[yi], ys[yi + 1], false, 0.4, merge);
    for (let xi = 0; xi < xs.length - 1; xi += 1) {
      const cell = cellRegion(mask, xs[xi], xs[xi + 1], ys[yi], ys[yi + 1]);
      const room = roomFromRegion(cell, mask, W, D);
      if (room) rooms.push(room);
    }
  }
  return rooms;
}

function cellRegion(mask: Mask, x0: number, x1: number, y0: number, y1: number): Region {
  const cell: Region = { n: 0, x0, x1, y0, y1, cells: [] };
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      if (!mask.data[y * mask.w + x]) {
        cell.n += 1;
        cell.cells.push(y * mask.w + x);
      }
    }
  }
  return cell;
}

function wallCuts(mask: Mask, x0: number, x1: number, y0: number, y1: number, horizontal: boolean, frac: number, merge: number) {
  const start = horizontal ? y0 : x0;
  const stop = horizontal ? y1 : x1;
  const span = horizontal ? x1 - x0 : y1 - y0;
  const cuts = [start];
  let band = -1;
  for (let i = start + 2; i < stop - 2; i += 1) {
    let n = 0;
    for (let j = horizontal ? x0 : y0; j < (horizontal ? x1 : y1); j += 1) {
      n += horizontal ? mask.data[i * mask.w + j] : mask.data[j * mask.w + i];
    }
    if (n > span * frac) {
      if (band < 0) band = i;
    } else if (band >= 0) {
      const cut = Math.round((band + i - 1) / 2);
      if (cut - cuts[cuts.length - 1] > merge) cuts.push(cut);
      band = -1;
    }
  }
  if (band >= 0) {
    const cut = Math.round((band + stop - 3) / 2);
    if (cut - cuts[cuts.length - 1] > merge) cuts.push(cut);
  }
  if (stop - cuts[cuts.length - 1] > merge) cuts.push(stop);
  else cuts[cuts.length - 1] = stop;
  return cuts;
}

function roomFromRegion(region: Region, mask: Mask, W: number, D: number): Entity | null {
  const scaleX = mask.w / Math.max(W, 0.001);
  const scaleY = mask.h / Math.max(D, 0.001);
  const area = region.n / (scaleX * scaleY);
  if (area < 4 || area > W * D * 0.55) return null;
  const bboxArea = Math.max(1, (region.x1 - region.x0) * (region.y1 - region.y0));
  const fill = region.n / bboxArea;
  const box = fill >= 0.38 && area >= 18 ? { x0: region.x0, y0: region.y0, x1: region.x1, y1: region.y1 } : largestRect(region, mask.w);
  const rw = (box.x1 - box.x0) / scaleX;
  const rd = (box.y1 - box.y0) / scaleY;
  if (rw < 2.2 || rd < 2.2 || rw * rd < 6) return null;
  if (rw > W * 0.9 && rd > D * 0.55) return null;
  const aspect = Math.max(rw, rd) / Math.max(Math.min(rw, rd), 0.1);
  if (aspect > 12 || (aspect > 6.5 && rw * rd < 40)) return null;
  return {
    id: nextEntityId(),
    k: "other",
    x: round2((box.x0 + box.x1) / 2 / scaleX),
    y: round2((box.y0 + box.y1) / 2 / scaleY),
    r: 0,
    w: round2(rw),
    d: round2(rd),
    door: box.y1 / scaleY > D * 0.55 ? "n" : "s",
    wall: rw * rd > W * D * 0.28 ? "open" : "solid",
    name: "Room",
  };
}

function largestRect(region: Region, width: number) {
  const heightMap = new Int32Array(region.x1 - region.x0);
  const occupied = new Set(region.cells);
  let best = { area: 0, x0: region.x0, y0: region.y0, x1: region.x0 + 1, y1: region.y0 + 1 };
  for (let y = region.y0; y < region.y1; y += 1) {
    for (let x = region.x0; x < region.x1; x += 1) {
      const i = x - region.x0;
      heightMap[i] = occupied.has(y * width + x) ? heightMap[i] + 1 : 0;
    }
    const stack: number[] = [];
    for (let i = 0; i <= heightMap.length; i += 1) {
      const height = i === heightMap.length ? 0 : heightMap[i];
      while (stack.length && heightMap[stack[stack.length - 1]] > height) {
        const top = stack.pop()!;
        const h = heightMap[top];
        const left = stack.length ? stack[stack.length - 1] + 1 : 0;
        const area = h * (i - left);
        if (area > best.area) {
          best = { area, x0: region.x0 + left, y0: y - h + 1, x1: region.x0 + i, y1: y + 1 };
        }
      }
      stack.push(i);
    }
  }
  return best;
}

function wallsFromMask(mask: Mask, W: number, D: number) {
  const walls: Entity[] = [];
  const seen = new Set<string>();
  const add = (horizontal: boolean, a: number, b: number, c: number) => {
    const length = b - a;
    if (length < 0.9) return;
    const key = `${horizontal ? 1 : 0}:${c.toFixed(1)}:${a.toFixed(1)}:${b.toFixed(1)}`;
    if (seen.has(key)) return;
    seen.add(key);
    walls.push({
      id: nextEntityId(),
      k: "psolid",
      x: round2(horizontal ? (a + b) / 2 : c),
      y: round2(horizontal ? c : (a + b) / 2),
      r: horizontal ? 0 : 1,
      len: round2(length),
    });
  };
  const minH = Math.max(10, Math.round(mask.w * 0.04));
  const minV = Math.max(10, Math.round(mask.h * 0.04));
  for (let y = 1; y < mask.h - 1; y += 2) {
    let x = 0;
    while (x < mask.w) {
      while (x < mask.w && !mask.data[y * mask.w + x]) x += 1;
      const a = x;
      while (x < mask.w && (mask.data[y * mask.w + x] || mask.data[(y - 1) * mask.w + x] || mask.data[(y + 1) * mask.w + x])) x += 1;
      if (x - a >= minH) add(true, (a / mask.w) * W, (x / mask.w) * W, (y / mask.h) * D);
    }
  }
  for (let x = 1; x < mask.w - 1; x += 2) {
    let y = 0;
    while (y < mask.h) {
      while (y < mask.h && !mask.data[y * mask.w + x]) y += 1;
      const a = y;
      while (y < mask.h && (mask.data[y * mask.w + x] || mask.data[y * mask.w + x - 1] || mask.data[y * mask.w + x + 1])) y += 1;
      if (y - a >= minV) add(false, (a / mask.h) * D, (y / mask.h) * D, (x / mask.w) * W);
    }
  }
  return mergeWalls(walls).slice(0, 80);
}

function mergeWalls(walls: Entity[]) {
  const next = walls.map((wall) => ({ ...wall }));
  for (let i = 0; i < next.length; i += 1) {
    for (let j = i + 1; j < next.length; j += 1) {
      if (next[i].r !== next[j].r) continue;
      const horizontal = next[i].r === 0;
      const same = horizontal ? Math.abs(next[i].y - next[j].y) < 0.35 : Math.abs(next[i].x - next[j].x) < 0.35;
      if (!same) continue;
      const a0 = horizontal ? next[i].x - (next[i].len || 0) / 2 : next[i].y - (next[i].len || 0) / 2;
      const a1 = horizontal ? next[i].x + (next[i].len || 0) / 2 : next[i].y + (next[i].len || 0) / 2;
      const b0 = horizontal ? next[j].x - (next[j].len || 0) / 2 : next[j].y - (next[j].len || 0) / 2;
      const b1 = horizontal ? next[j].x + (next[j].len || 0) / 2 : next[j].y + (next[j].len || 0) / 2;
      if (Math.min(a1, b1) - Math.max(a0, b0) < -0.15) continue;
      const start = Math.min(a0, b0);
      const stop = Math.max(a1, b1);
      next[i].len = round2(stop - start);
      if (horizontal) next[i].x = round2((start + stop) / 2);
      else next[i].y = round2((start + stop) / 2);
      next.splice(j, 1);
      j -= 1;
    }
  }
  return next.filter((wall) => (wall.len || 0) >= 1.6).sort((left, right) => (right.len || 0) - (left.len || 0));
}
