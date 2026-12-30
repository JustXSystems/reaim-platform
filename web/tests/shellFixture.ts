import assert from "node:assert/strict";
import { roomsFromShell } from "../src/studio/cadRooms";
import { buildShell } from "../src/studio/cadShell";
import { strip } from "../src/studio/planGeometry";
import type { Ring } from "../src/studio/roomShape";
import type { Shell } from "../src/studio/shell";
import type { Entity, FurnitureKind, LayoutDoc } from "../src/studio/types";

type Pt = [number, number];
const box = (x0: number, y0: number, x1: number, y1: number): Ring => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const base = (ring: Ring) => ({ layer: "N-EXISTING", ring, solid: false });
const swing = (hinge: Pt, r: number, from: number, to: number, group: number) => {
  const points = Array.from({ length: 33 }, (_, step): Pt => [hinge[0] + r * Math.cos(from + ((to - from) * step) / 32), hinge[1] + r * Math.sin(from + ((to - from) * step) / 32)]);
  return [
    { kind: "open" as const, layer: "N-DOOR", points, arc: { x: hinge[0], y: hinge[1], r }, group },
    { kind: "open" as const, layer: "N-DOOR", points: [hinge, points[32]], group },
  ];
};

/** An L-shaped building, 16 × 12 m with the bottom right corner missing, and one outside door in the top wall. */
export function buildingShell(): Shell {
  const built = buildShell({
    W: 16,
    D: 12,
    paths: [
      { kind: "wall", layer: "N-PRTN-GYP", points: [[7.95, 0.2], [7.95, 3]] },
      { kind: "wall", layer: "N-PRTN-GYP", points: [[8.05, 0.2], [8.05, 3]] },
      { kind: "wall", layer: "N-PRTN-GYP", points: [[7.95, 4], [7.95, 6]] },
      { kind: "wall", layer: "N-PRTN-GYP", points: [[8.05, 4], [8.05, 6]] },
      ...swing([8, 3], 1, Math.PI / 2, 0, 1),
      ...swing([3, 0.1], 1, Math.PI / 2, 0, 2),
    ],
    labels: [{ text: "RECEPTION", x: 4, y: 6 }, { text: "MEETING & REVIEW", x: 12, y: 3 }],
    hatches: [box(0, 0, 3, 0.2), box(4, 0, 16, 0.2), box(0, 0, 0.2, 12), box(0, 11.8, 8, 12), box(7.8, 6, 8, 12), box(7.8, 6, 16, 6.2), box(15.8, 0, 16, 6.2)].map(base).concat([{ layer: "N-EXISTING", ring: box(3, 8, 3.5, 8.5), solid: true }]),
  } as never);
  assert.ok(built);
  return built.shell;
}

/** One open floor with five outside walls, two of them slanted, and a door in the top wall. */
export function openFloor(): Shell {
  const corners: Ring = [[0.2, 0.2], [35.8, 0.2], [35.8, 14], [25, 23.8], [0.2, 19]];
  const walls = corners.map((from, index) => strip(from, corners[(index + 1) % corners.length], 0.3, 0.15));
  const top: Ring[] = [strip([0.2, 0.2], [8, 0.2], 0.3, 0.15), strip([9, 0.2], [35.8, 0.2], 0.3, 0.15)];
  const points = Array.from({ length: 33 }, (_, step): [number, number] => [8 + Math.cos((Math.PI / 2) * (1 - step / 32)), 0.2 + Math.sin((Math.PI / 2) * (1 - step / 32))]);
  const built = buildShell({
    W: 36,
    D: 24,
    paths: [
      { kind: "open", layer: "N-DOOR", points, arc: { x: 8, y: 0.2, r: 1 }, group: 1 },
      { kind: "open", layer: "N-DOOR", points: [[8, 0.2], points[0]], group: 1 },
    ],
    labels: [],
    hatches: [...top, ...walls.slice(1)].map((ring) => ({ layer: "N-EXISTING", ring, solid: false })).concat([{ layer: "N-EXISTING", ring: [[17, 11], [17.6, 11], [17.6, 11.6], [17, 11.6]], solid: true }]),
  } as never);
  assert.ok(built);
  return built.shell;
}

export const structure = (shell: Shell): LayoutDoc => ({ W: shell.W, D: shell.D, ents: roomsFromShell(shell), fin: "signature", notes: ["Converted from ell.dwg."], shell, fit: 0 });

let serial = 0;
export const item = (k: FurnitureKind, x: number, y: number, r = 0): Entity => ({ id: `t${(serial += 1)}`, k, x, y, r });
