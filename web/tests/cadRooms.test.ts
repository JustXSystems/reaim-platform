import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isRoom } from "../src/studio/catalog";
import { roomsFromCad } from "../src/studio/cadRooms";
import { pointInPolygon, roomArea } from "../src/studio/roomShape";
import type { CadModel } from "../src/studio/cadModel";

function wall(x0: number, y0: number, x1: number, y1: number): CadModel["hatches"] extends (infer T)[] | undefined ? T : never {
  return {
    layer: "N-EXISTING",
    ring: [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ],
  };
}

describe("CAD hatch rooms", () => {
  test("hatched walls and a closed door keep labelled rooms on their own polygons", () => {
    const cad: CadModel = {
      W: 12,
      D: 8,
      hatches: [
        wall(0, 0, 12, 0.15),
        wall(0, 7.85, 12, 8),
        wall(0, 0, 0.15, 8),
        wall(11.85, 0, 12, 8),
        wall(5.9, 0.15, 6.1, 3.4),
        wall(5.9, 4.4, 6.1, 7.85),
      ],
      paths: [
        { kind: "open", layer: "N-DOOR-WOODEN", points: [[5.9, 3.4], [6.1, 4.4]] },
        { kind: "wall", layer: "N-PRTN-GYP", points: [[6, 0.15], [6, 3.4]] },
        { kind: "wall", layer: "N-PRTN-GYP", points: [[6, 4.4], [6, 7.85]] },
      ],
      labels: [
        { text: "CABIN 1", x: 3, y: 4 },
        { text: "MEETING", x: 9, y: 4 },
      ],
    };
    const rooms = roomsFromCad(cad, 12, 8).entities.filter(isRoom);
    const names = rooms.map((room) => room.name || "");
    assert.equal(names.includes("Cabin 1"), true, names.join(", "));
    assert.equal(names.includes("Meeting"), true, names.join(", "));
    const cabin = rooms.find((room) => room.name === "Cabin 1");
    const meeting = rooms.find((room) => room.name === "Meeting");
    assert.ok(cabin?.poly && meeting?.poly);
    assert.equal(pointInPolygon([9, 4], cabin!.poly!, 0.05), false);
    assert.equal(pointInPolygon([3, 4], meeting!.poly!, 0.05), false);
    assert.ok(roomArea(cabin!) > 35 && roomArea(cabin!) < 50, `cabin area ${roomArea(cabin!)}`);
    assert.ok(roomArea(meeting!) > 35 && roomArea(meeting!) < 50, `meeting area ${roomArea(meeting!)}`);
  });

  test("a partition that stops short of the far wall still splits labelled kitchens", () => {
    const cad: CadModel = {
      W: 16,
      D: 6,
      hatches: [
        wall(0, 0, 16, 0.15),
        wall(0, 5.85, 16, 6),
        wall(0, 0, 0.15, 6),
        wall(15.85, 0, 16, 6),
      ],
      paths: [
        { kind: "wall", layer: "N-PRTN-GYP", points: [[8, 0.15], [8, 4.7]] },
        { kind: "wall", layer: "N-WALL-150", points: [[0.15, 5.85], [15.85, 5.85]] },
      ],
      labels: [
        { text: "NON VEG KITCHEN", x: 4, y: 3 },
        { text: "VEG KITCHEN", x: 12, y: 3 },
      ],
    };
    const rooms = roomsFromCad(cad, 16, 6).entities.filter(isRoom);
    const names = rooms.map((room) => room.name || "");
    assert.equal(names.includes("Non Veg Kitchen"), true, names.join(", "));
    assert.equal(names.includes("Veg Kitchen"), true, names.join(", "));
    const veg = rooms.find((room) => room.name === "Veg Kitchen");
    const non = rooms.find((room) => room.name === "Non Veg Kitchen");
    assert.ok(veg?.poly && non?.poly);
    assert.equal(pointInPolygon([12, 3], non!.poly!, 0.05), false);
    assert.equal(pointInPolygon([4, 3], veg!.poly!, 0.05), false);
  });
});
