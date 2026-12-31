import assert from "node:assert/strict";
import { describe, test } from "node:test";
import "./canvasEnv";
import { buildShell, spaceKind } from "../src/studio/cadShell";
import type { CadModel } from "../src/studio/cadModel";
import { readDxf } from "../src/studio/importDxf";
import { filled, fromRings, grow, region, regionArea, seal, shapeHas, shapesOf, subtract, tidyRing, union } from "../src/studio/planGeometry";
import { pointInPolygon, polygonArea, type Ring } from "../src/studio/roomShape";
import { cleanShell, moveShell, scaleShell, turnShell, type Shell } from "../src/studio/shell";

type Pt = [number, number];

const box = (x0: number, y0: number, x1: number, y1: number): Ring => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const close = (actual: number, expected: number, slack: number, what: string) => assert.ok(Math.abs(actual - expected) <= slack, `${what}: ${actual.toFixed(3)} instead of ${expected}`);
const arc = (cx: number, cy: number, r: number, from: number, to: number, steps = 32): Pt[] =>
  Array.from({ length: steps + 1 }, (_, step) => {
    const angle = from + ((to - from) * step) / steps;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  });

const base = (ring: Ring) => ({ layer: "N-EXISTING", ring, solid: false });
const line = (layer: string, ...points: Pt[]) => ({ kind: "wall" as const, layer, points });
/** A partition drawn the usual way, as its two faces. */
const faces = (x0: number, y0: number, x1: number, y1: number) =>
  x1 - x0 > y1 - y0 ? [line("N-PRTN-GYP", [x0, y0], [x1, y0]), line("N-PRTN-GYP", [x0, y1], [x1, y1])] : [line("N-PRTN-GYP", [x0, y0], [x0, y1]), line("N-PRTN-GYP", [x1, y0], [x1, y1])];
/** A door hinged at one end of an opening, drawn as a leaf and its swing. */
const door = (hinge: Pt, r: number, from: number, to: number, group: number) => {
  const swing = arc(hinge[0], hinge[1], r, from, to);
  return [
    { kind: "open" as const, layer: "N-DOOR", points: swing, arc: { x: hinge[0], y: hinge[1], r }, group },
    { kind: "open" as const, layer: "N-DOOR", points: [hinge, swing[swing.length - 1]] as Pt[], group },
  ];
};
const shellWalls = [box(0, 0, 12, 0.2), box(0, 7.8, 12, 8), box(0, 0, 0.2, 8), box(11.8, 0, 12, 8)].map(base);

function read(cad: Partial<CadModel>): Shell {
  const built = buildShell({ W: 12, D: 8, paths: [], labels: [], hatches: shellWalls, ...cad } as CadModel);
  assert.ok(built, "no structure was read");
  return built.shell;
}
const named = (shell: Shell, name: string) => {
  const room = shell.rooms.find((item) => item.name === name);
  assert.ok(room, `${name} is missing from ${shell.rooms.map((item) => item.name).join(", ")}`);
  return room;
};

describe("plan geometry", () => {
  test("joins, cuts, and fills shapes whichever way they were drawn", () => {
    const left = fromRings([box(0, 0, 2, 2)]);
    const right = fromRings([[...box(1, 0, 3, 2)].reverse()]);
    close(regionArea(union(left, right)), 6, 1e-6, "union");
    close(regionArea(subtract(left, right)), 2, 1e-6, "difference");
    const donut = region([{ ring: box(0, 0, 4, 4), holes: [box(1, 1, 3, 3)] }]);
    close(regionArea(donut), 12, 1e-6, "ring with a hole");
    close(regionArea(filled(donut)), 16, 1e-6, "filled ring");
    close(regionArea(grow(donut, 0.5)), 24, 1e-3, "grown ring");
  });

  test("bridges a gap no wider than twice the reach", () => {
    const walls = fromRings([box(0, 0, 1, 1), box(1.1, 0, 2, 1)]);
    assert.equal(shapesOf(seal(walls, 0.06)).length, 1);
    assert.equal(shapesOf(seal(walls, 0.04)).length, 2);
  });

  test("walls that almost coincide never break the overlay", () => {
    const rings = Array.from({ length: 60 }, (_, index) => box(index * 0.1, 1e-5 * (index % 3), index * 0.1 + 0.100003, 0.15 + 1e-5 * (index % 2)));
    close(regionArea(fromRings(rings)), 0.9, 0.01, "run of touching pieces");
  });

  test("finds points inside large curved outlines exactly as the plain test does", () => {
    const ring = [...arc(0, 0, 10, 0, Math.PI, 300), ...arc(0, 0, 7, Math.PI, 0, 300)];
    const shape = { ring, holes: [] };
    for (let step = 0; step < 900; step += 1) {
      const [x, y] = [((step * 7.31) % 22) - 11, ((step * 3.77) % 13) - 1.5];
      assert.equal(shapeHas(shape, x, y), pointInPolygon([x, y], ring), `${x}, ${y}`);
    }
  });

  test("simplifying never cuts off a corner made of tiny steps", () => {
    const ring = [...arc(5, 5, 1, 0, Math.PI / 2, 600), [0, 6], [0, 0], [6, 0]] as Ring;
    const tidy = tidyRing(ring);
    assert.ok(tidy.length < 60, `${tidy.length} points left`);
    close(polygonArea(tidy), polygonArea(ring), 0.01, "area");
  });
});

describe("structure from CAD vectors", () => {
  test("two rooms divided by a partition with a door are measured to their wall faces", () => {
    const shell = read({
      paths: [...faces(5.95, 0.2, 6.05, 3), ...faces(5.95, 4, 6.05, 7.8), ...door([6, 3], 1, Math.PI / 2, 0, 1)],
      labels: [{ text: "CABIN 1", x: 3, y: 4 }, { text: "MEETING", x: 9, y: 4 }],
    });
    close(named(shell, "Cabin 1").area, 5.75 * 7.6, 0.4, "cabin");
    close(named(shell, "Meeting").area, 5.75 * 7.6, 0.4, "meeting");
    close(shell.gross, 96, 0.3, "gross area");
    assert.equal(shell.doors.length, 1);
    close(shell.doors[0].width, 1, 0.02, "door width");
    assert.deepEqual(shell.doors[0].at.map((value) => Math.round(value * 10) / 10), [6, 3.5]);
    assert.deepEqual(shell.issues, []);
  });

  test("a curved partition keeps its curve", () => {
    const shell = read({
      paths: [line("N-PRTN-GYP", ...arc(0.2, 0.2, 5, 0, Math.PI / 2, 64)), line("N-PRTN-GYP", ...arc(0.2, 0.2, 5.1, 0, Math.PI / 2, 64))],
      labels: [{ text: "RECEPTION", x: 2, y: 2 }, { text: "CAFETERIA", x: 9, y: 6 }],
    });
    const lobby = named(shell, "Reception");
    close(lobby.area, (Math.PI * 25) / 4, 0.15, "quarter-round room");
    assert.ok(lobby.ring.length > 12, "the curve was flattened");
    assert.equal(pointInPolygon([4.9, 4.9], lobby.ring), false);
  });

  test("an L-shaped building keeps its outline and never fills the missing corner", () => {
    const shell = read({
      hatches: [box(0, 0, 12, 0.2), box(0, 0, 0.2, 8), box(0, 7.8, 6, 8), box(5.8, 4, 6, 8), box(6, 4, 12, 4.2), box(11.8, 0, 12, 4.2)].map(base),
      labels: [{ text: "OPEN OFFICE", x: 3, y: 3 }],
    });
    close(shell.gross, 12 * 8 - 6 * 3.8, 0.4, "gross area");
    assert.equal(shell.outline.some((ring) => pointInPolygon([9, 6], ring)), false);
  });

  test("columns, a lift, a shaft, and a staircase are recognised", () => {
    const treads = Array.from({ length: 9 }, (_, index) => line("N-EXISTING", [9, 0.6 + index * 0.3], [10.6, 0.6 + index * 0.3]));
    const shell = read({
      hatches: [...shellWalls, { layer: "N-EXISTING", ring: box(3, 3, 3.6, 3.6), solid: true }, ...[box(0.2, 6, 2.4, 6.15), box(2.25, 6, 2.4, 7.8), box(4, 6, 6.2, 6.15), box(4, 6, 4.15, 7.8), box(6.05, 6, 6.2, 7.8), box(8.6, 0.2, 8.8, 4), box(8.6, 4, 11.8, 4.2)].map(base)],
      paths: [...treads, line("N-EXISTING", [4.15, 6.15], [6.05, 7.8]), line("N-EXISTING", [6.05, 6.15], [4.15, 7.8])],
      labels: [{ text: "P. LIFT", x: 1.2, y: 7 }, { text: "CAFETERIA", x: 5, y: 2 }],
    });
    assert.equal(shell.columns.length, 1);
    assert.equal(shell.stairs.length, 1);
    assert.equal(shell.stairs[0].treads.length, 9);
    assert.equal(shell.rooms.some((room) => room.kind === "lift"), true);
    assert.equal(shell.rooms.some((room) => room.kind === "shaft"), true);
    const stairs = shell.rooms.find((room) => room.kind === "staircase");
    assert.ok(stairs && !stairs.printed, "the staircase needs its own space, marked as not printed");
  });

  test("a hatched wall with small cavities is still a wall", () => {
    const cavities = [box(6.05, 1, 6.25, 1.4), box(6.05, 2, 6.25, 2.4), box(6.05, 3, 6.25, 3.4), box(6.05, 5, 6.25, 5.4)];
    const shell = read({
      hatches: [...shellWalls.slice(0, 2).map((item) => item), ...shellWalls.slice(2), { layer: "N-EXISTING", ring: box(6, 0.2, 6.3, 7.8), holes: cavities, solid: false }],
      labels: [{ text: "CABIN 1", x: 3, y: 4 }, { text: "MEETING", x: 9, y: 4 }],
    });
    close(named(shell, "Cabin 1").area, 5.8 * 7.6, 0.3, "cabin");
    close(named(shell, "Meeting").area, 5.5 * 7.6, 0.3, "meeting");
  });

  test("furniture and equipment names never become rooms", () => {
    const shell = read({
      paths: [{ kind: "fine", layer: "N-FURN", points: [[4, 4], [6, 4], [6, 5], [4, 5], [4, 4]] }],
      labels: [{ text: "CAFETERIA", x: 3, y: 3 }, { text: "WORK TABLE WITH SINK", x: 5, y: 4.5 }, { text: "+150MM LVL", x: 8, y: 6 }],
    });
    assert.deepEqual(shell.rooms.map((room) => room.name), ["Cafeteria"]);
    assert.equal(shell.walls.some((wall) => shapeHas(wall, 5, 4)), false);
  });

  test("a wide open boundary between two named areas is reported as estimated", () => {
    const shell = read({
      paths: faces(5.95, 0.2, 6.05, 4.6),
      labels: [{ text: "CAFETERIA", x: 3, y: 3 }, { text: "RECEPTION", x: 9, y: 3 }],
    });
    named(shell, "Cafeteria");
    named(shell, "Reception");
    assert.ok(shell.issues.some((issue) => /share an open space/.test(issue)), shell.issues.join(" | "));
  });

  /** Two overlapping panels on neighbouring tracks, standing in a gap of the top wall. */
  const sliding = [line("N-EXISTING", [3, 0.12], [3, 0.07], [4.55, 0.07], [4.55, 0.12]), line("N-EXISTING", [4.5, 0.17], [4.5, 0.12], [6, 0.12], [6, 0.17])];
  const front = [box(0, 0, 3, 0.2), box(6, 0, 12, 0.2), ...shellWalls.slice(1).map((item) => item.ring)].map(base);

  test("sliding panels between the street and a lobby are the entrance", () => {
    const shell = read({ hatches: front, paths: [...sliding, line("N-EXISTING", [3, 0.02], [6, 0.02])], labels: [{ text: "ENTRANCE LOBBY", x: 6, y: 4 }] });
    const entries = shell.doors.filter((item) => item.kind === "entry");
    assert.equal(entries.length, 1, JSON.stringify(shell.doors));
    close(entries[0].width, 3, 0.05, "entrance width");
    close(entries[0].at[0], 4.5, 0.05, "entrance position");
  });

  test("the same panels in an office wall are a window, not a door", () => {
    const shell = read({ hatches: front, paths: [...sliding, line("N-EXISTING", [3, 0.02], [6, 0.02])], labels: [{ text: "OPEN OFFICE", x: 6, y: 4 }] });
    assert.deepEqual(shell.doors, []);
  });

  test("a swing door through the outer wall is an exit", () => {
    const shell = read({
      hatches: [box(0, 0, 4, 0.2), box(5, 0, 12, 0.2), ...shellWalls.slice(1).map((item) => item.ring)].map(base),
      paths: door([4, 0.1], 1, Math.PI / 2, 0, 1),
      labels: [{ text: "OPEN OFFICE", x: 6, y: 4 }],
    });
    assert.deepEqual(shell.doors.map((item) => item.kind), ["exit"]);
  });

  test("a door hung on a short free-standing stub is kept, and a stray mark is not a wall", () => {
    const shell = read({
      paths: [...door([6, 4], 0.65, Math.PI / 2, 0, 1), line("N-PRTN-GYP", [9, 5], [9.3, 5], [9.3, 5.3], [9, 5.3], [9, 5])],
      hatches: [...shellWalls, base(box(5.85, 3.95, 6, 4.05)), base(box(6, 4.65, 6.1, 4.8))],
      labels: [{ text: "LADIES TOILET", x: 3, y: 4 }],
    });
    assert.equal(shell.doors.length, 1);
    assert.equal(shell.walls.some((wall) => shapeHas(wall, 5.92, 4)), true, "the stub was removed");
    assert.equal(shell.walls.some((wall) => shapeHas(wall, 9, 5.15)), false, "the stray mark became a wall");
  });

  test("a service name printed inside a room never turns its door into a shaft door", () => {
    const shell = read({
      paths: [...faces(5.95, 0.2, 6.05, 3), ...faces(5.95, 3.9, 6.05, 7.8), ...door([6, 3], 0.9, Math.PI / 2, 0, 1)],
      labels: [{ text: "GENTS TOILET", x: 3, y: 4 }, { text: "COM", x: 2, y: 6 }, { text: "CAFETERIA", x: 9, y: 4 }],
    });
    assert.deepEqual(shell.doors.map((item) => item.kind), ["door"]);
  });

  describe("a table drawn on a wall layer", () => {
    const table: Pt[] = [[3, 3], [9, 3], [9, 4.2], [3, 4.2]];
    const seat = (x: number, y: number) => ({ kind: "seat" as const, name: null, points: [[x, y]] as Pt[] });
    const chairs = [3.6, 4.8, 6, 7.2, 8.4].flatMap((x) => [seat(x, 2.6), seat(x, 4.6)]);
    const labels = [{ text: "BOARD ROOM", x: 6, y: 6.5 }];
    const solid = (cad: Partial<CadModel>) => {
      const shell = read({ labels, fittings: chairs, ...cad });
      const said = shell.issues.some((issue) => /read as a table/.test(issue));
      return { shell, said, wall: shell.walls.some((wall) => shapeHas(wall, 3.02, 3.6) || shapeHas(wall, 6, 3.01) || shapeHas(wall, 6, 3.6)) };
    };

    test("is taken out of the walls and reported", () => {
      for (const outline of [[...table, table[0]], [[3, 3.8], [3, 3], [9, 3], [9, 4.2], [3, 4.2]] as Pt[]]) {
        const { shell, said, wall } = solid({ paths: [line("N-PRTN-GYP", ...outline)] });
        assert.equal(wall, false, "the table stands as a wall");
        assert.equal(said, true, shell.issues.join(" | "));
        close(named(shell, "Board Room").area, 11.6 * 7.6, 0.3, "board room");
      }
    });

    test("stays a wall without chairs, or when a wall meets it", () => {
      const outline = line("N-PRTN-GYP", ...table, table[0]);
      assert.equal(solid({ paths: [outline], fittings: [] }).said, false);
      assert.equal(solid({ paths: [outline, ...faces(9, 3.5, 11.8, 3.6)] }).said, false);
      // Chairs inside the outline mean it is a room.
      assert.equal(solid({ paths: [outline], fittings: [3.6, 4.8, 6, 7.2].map((x) => seat(x, 3.6)) }).said, false);
    });
  });

  test("names on the drawing map to the right kind of space", () => {
    assert.equal(spaceKind("P. Lift"), "lift");
    assert.equal(spaceKind("Ser.lift Lobby"), "lobby");
    assert.equal(spaceKind("Gents Toilet"), "menwc");
    assert.equal(spaceKind("Ladies Toilet"), "womenwc");
    assert.equal(spaceKind("H.toilet"), "accessible");
    assert.equal(spaceKind("PHE Shaft"), "shaft");
    assert.equal(spaceKind("Store For Kitchen"), "pantry");
  });
});

describe("DXF structure", () => {
  const text = (...pairs: Array<string | number>) => pairs.map(String);
  const file = (...entities: string[][]) => [...text(0, "SECTION", 2, "HEADER", 9, "$INSUNITS", 70, 6, 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES"), ...entities.flat(), ...text(0, "ENDSEC", 0, "EOF")].join("\n");
  const corners = (ring: Ring) => ring.flatMap(([x, y]) => text(10, x, 20, y));
  const edges = (ring: Ring) => ring.flatMap(([x, y], index) => text(72, 1, 10, x, 20, y, 11, ring[(index + 1) % ring.length][0], 21, ring[(index + 1) % ring.length][1]));
  const loop = (ring: Ring) => text(92, 2, 72, 0, 73, 1, 93, ring.length).concat(corners(ring), text(97, 0));
  const hatch = (...loops: string[][]) => text(0, "HATCH", 8, "A-WALL", 10, 0, 20, 0, 2, "SOLID", 70, 1, 71, 0, 91, loops.length).concat(loops.flat(), text(75, 0, 76, 1, 98, 1, 10, 50, 20, 50));
  const outline = text(0, "LWPOLYLINE", 8, "A-WALL", 90, 4, 70, 1).concat(corners(box(0, 0, 12, 8)));
  const name = (value: string, x: number, y: number) => text(0, "TEXT", 8, "TEXT", 10, x, 20, y, 40, 0.3, 1, value);

  test("hatched walls are read from corner loops, edge loops, and holes", () => {
    const ring = hatch(loop(box(0, 0, 12, 8)), loop(box(0.2, 0.2, 11.8, 7.8)));
    const divider = hatch(text(92, 1, 93, 4).concat(edges(box(6, 0.2, 6.2, 7.8)), text(97, 0)));
    const drawing = readDxf(file(outline, ring, divider, name("CABIN 1", 2, 4), name("MEETING", 8, 4)));
    const shell = drawing.cad.shell;
    assert.ok(shell, "no structure was read from the DXF");
    close(named(shell, "Cabin 1").area, 5.8 * 7.6, 0.3, "cabin");
    close(named(shell, "Meeting").area, 5.6 * 7.6, 0.3, "meeting");
  });
});

describe("saved structures", () => {
  const shell = () => read({ paths: faces(5.95, 0.2, 6.05, 7.8), labels: [{ text: "CABIN 1", x: 3, y: 4 }, { text: "MEETING", x: 9, y: 4 }] });

  test("moving, scaling, and turning keep areas consistent", () => {
    const source = shell();
    const cabin = named(source, "Cabin 1").area;
    close(polygonArea(named(moveShell(source, 3, 4), "Cabin 1").ring), polygonArea(named(source, "Cabin 1").ring), 1e-6, "moved");
    close(named(scaleShell(source, 2, 2), "Cabin 1").area, cabin * 4, 1e-6, "scaled");
    const turned = turnShell(source);
    assert.deepEqual([turned.W, turned.D], [source.D, source.W]);
    close(polygonArea(named(turned, "Cabin 1").ring), polygonArea(named(source, "Cabin 1").ring), 1e-6, "turned");
    assert.ok(turned.outline.flat().every(([x, y]) => x >= -1e-6 && y >= -1e-6 && x <= turned.W + 1e-6 && y <= turned.D + 1e-6), "the turned plan left its sheet");
  });

  test("a saved structure is accepted whole and a damaged one is refused", () => {
    const saved = JSON.parse(JSON.stringify(shell()));
    assert.deepEqual(cleanShell(saved), saved);
    assert.equal(cleanShell(undefined), undefined);
    assert.equal(cleanShell({ ...saved, outline: [[[0, 0], ["x", 1], [2, 2]]] }), undefined);
    assert.equal(cleanShell({ ...saved, rooms: [{ name: "No outline" }] }), undefined);
  });
});
