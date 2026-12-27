import { ROOMS, round1 } from "./catalog";
import { nextEntityId, resetIds } from "./ids";
import type { Brief, Entity, LayoutDoc, OptionId } from "./types";

function add(
  entities: Entity[],
  kind: Entity["k"],
  x: number,
  y: number,
  rotation = 0,
  extra: Partial<Entity> = {},
) {
  const entity: Entity = {
    id: nextEntityId(),
    k: kind,
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
    r: rotation,
    ...extra,
  };
  entities.push(entity);
  return entity;
}

export function layoutFromBrief(brief: Brief, option: OptionId): LayoutDoc {
  const W = brief.W;
  const D = brief.D;
  const entities: Entity[] = [];
  const top = 4.2;
  const bottom = 4;
  const notes: string[] = [];
  let meetings = brief.meet;
  let cabins = brief.cab;
  while (meetings * 4.4 + cabins * 3.2 > W + 0.01 && (meetings || cabins)) {
    if (cabins > meetings) cabins -= 1;
    else meetings -= 1;
  }
  if (meetings < brief.meet || cabins < brief.cab) {
    notes.push(`Only ${meetings} meeting rooms and ${cabins} cabins fit along a ${W} m wall.`);
  }
  const scale = meetings + cabins ? Math.min(1.35, W / (meetings * 5 + cabins * 3.6)) : 1;
  let x = 0;
  let track = 0;
  for (let i = 0; i < meetings + cabins; i += 1) {
    const kind = i < meetings ? "meeting" : "cabin";
    const raw = (kind === "meeting" ? 5 : 3.6) * scale;
    const width = round1(round1(track + raw) - x);
    track += raw;
    add(entities, kind, x + width / 2, top / 2, 0, {
      w: width,
      d: top,
      door: "s",
      wall: ROOMS[kind].wall,
      name: kind === "meeting" ? `Meeting ${i + 1}` : `Cabin ${i - meetings + 1}`,
    });
    if (kind === "meeting") add(entities, width > 4.3 ? "meet8" : "meet4", x + width / 2, top / 2 + 0.15);
    else {
      add(entities, "exec", x + width / 2, top / 2 + 0.05);
      if (width > 3.5) add(entities, "plant", x + 0.45, top - 0.5);
    }
    x = round1(x + width);
  }
  if (W - x > 2.6) {
    add(entities, "sofa", x + (W - x) / 2, 0.6, 2);
    add(entities, "plant", W - 0.5, 0.5);
  }
  const pantryW = round1(Math.min(7, W * 0.23));
  const receptionW = round1(Math.min(9, W * 0.3));
  const loungeW = round1(Math.min(8, W * 0.26));
  const y0 = D - bottom;
  add(entities, "pantry", pantryW / 2, D - bottom / 2, 0, { w: pantryW, d: bottom, door: "n", wall: "solid", name: "Pantry" });
  add(entities, "counter", Math.min(pantryW / 2, 1.75), D - 0.5);
  for (let i = 0, n = pantryW > 5 ? 2 : 1; i < n; i += 1) add(entities, "cafe", (pantryW * (i + 0.5)) / n, y0 + 1.95);
  add(entities, "reception", W / 2, D - bottom / 2, 0, { w: receptionW, d: bottom, door: "n", wall: "open", name: "Reception" });
  add(entities, "recep", W / 2, y0 + 1.35);
  if (receptionW > 6.8) {
    add(entities, "sofa", W / 2 - receptionW / 2 + 0.7, D - 1.7, 1);
    add(entities, "plant", W / 2 + receptionW / 2 - 0.5, D - 0.6);
  }
  add(entities, "lounge", W - loungeW / 2, D - bottom / 2, 0, { w: loungeW, d: bottom, door: "n", wall: "open", name: "Lounge" });
  add(entities, "sofa", W - loungeW / 2, D - 0.65);
  add(entities, "coffee", W - loungeW / 2, D - 1.75);
  add(entities, "arm", W - loungeW / 2 - 0.7, D - 2.75, 2);
  add(entities, "arm", W - loungeW / 2 + 0.7, D - 2.75, 2);
  add(entities, "plant", W - 0.5, D - 0.5);
  let booths = brief.booth + (option === "C" ? 1 : 0);
  const gaps: Array<[number, number]> = [
    [pantryW, W / 2 - receptionW / 2],
    [W / 2 + receptionW / 2, W - loungeW],
  ];
  for (const [start, end] of gaps) {
    const count = Math.min(booths, Math.floor((end - start) / 1.25));
    for (let i = 0; i < count; i += 1) {
      add(entities, "booth", (start + end) / 2 + (i - (count - 1) / 2) * 1.25, D - 0.7);
    }
    booths -= count;
  }
  if (booths > (option === "C" ? 1 : 0)) notes.push(`${booths} phone booths did not fit beside reception.`);
  const want = Math.round(brief.ws * (option === "A" ? 1.1 : option === "C" ? 0.8 : 1));
  const mid = y0 - top;
  const rows = Math.max(1, Math.floor((mid - 2.2 + 1.2 + 0.001) / 4.2));
  const cluster = option === "C" ? 4 : 6;
  const gap = option === "C" ? 1.7 : 1.2;
  const widthOf = (count: number) => count * 1.4 + (Math.ceil(count / cluster) - 1) * gap;
  let cols = Math.ceil(want / (2 * rows));
  while (cols && widthOf(cols) > W - 2.4 + 0.001) cols -= 1;
  const pitch = rows > 1 ? Math.min((mid - 2.6 - 3) / (rows - 1), option === "A" ? 4.2 : 5) : 0;
  const height = 3 + (rows - 1) * pitch;
  const startX = (W - widthOf(cols)) / 2;
  let left = want;
  for (let i = 0; i < rows; i += 1) {
    const cy = top + (mid - height) / 2 + 1.5 + i * pitch;
    for (let j = 0; j < cols; j += 1) {
      for (const u of [2, 0]) {
        if (left > 0) {
          left -= 1;
          add(entities, "desk", startX + j * 1.4 + Math.floor(j / cluster) * gap + 0.7, cy + (u ? -0.75 : 0.75), u);
        }
      }
    }
    if (option !== "A") {
      for (let j = cluster; j < cols; j += cluster) {
        add(entities, "plant", startX + j * 1.4 + (Math.floor(j / cluster) - 0.5) * gap, cy);
      }
    }
  }
  if (left > 0) notes.push(`${want - left} of ${want} workstations fit with 1.2 m aisles.`);
  return {
    W,
    D,
    ents: entities,
    fin: option === "A" ? "essential" : option === "C" ? "premium" : "signature",
    notes,
  };
}

export function generateOptions(brief: Brief) {
  resetIds(1);
  return {
    A: layoutFromBrief(brief, "A"),
    B: layoutFromBrief(brief, "B"),
    C: layoutFromBrief(brief, "C"),
  };
}

export function makeLibraryItem(kind: Entity["k"], x: number, y: number): Entity {
  if (kind in ROOMS) {
    const room = ROOMS[kind as keyof typeof ROOMS];
    return { id: nextEntityId(), k: kind, x, y, r: 0, w: room.w, d: room.d, door: "s", wall: room.wall, name: room.n };
  }
  return { id: nextEntityId(), k: kind, x, y, r: 0 };
}
