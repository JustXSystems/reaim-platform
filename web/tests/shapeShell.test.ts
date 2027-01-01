import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultContext } from "../src/compliance/context";
import { evaluateCompliance } from "../src/compliance/evaluate";
import { compliantPlan } from "../src/compliance/generate";
import { furnitureSpec, isRoom } from "../src/studio/catalog";
import { footprint } from "../src/studio/geometry";
import { shellBlock } from "../src/studio/collide";
import { pointInPolygon } from "../src/studio/roomShape";
import { boxShape, shapedFloor, shellFromFloorShape } from "../src/studio/shapeShell";
import { inOutline } from "../src/studio/shell";
import { briefFromInputs, generateStudioLayouts } from "../src/studio/viditEngine";
import { syncFloorInputs } from "../src/studio/studioOnboard";
import { defaultLook } from "../src/knowledge/rules";
import type { Brief, LayoutDoc } from "../src/studio/types";

const brief = briefFromInputs({ areaSqft: 8000, seats: 40, density: 120, lengthFt: 90, widthFt: 70 });
const studioBrief = (shape: string) => {
  const floor = syncFloorInputs({ areaSqft: 8000, lengthFt: 0, widthFt: 0, density: 100, seats: 80, shape: "rect" }, "shape", { shape, areaSqft: 8000 });
  return briefFromInputs(floor);
};
const look = defaultLook();

function inside(doc: LayoutDoc) {
  const shell = doc.shell!;
  for (const entity of doc.ents) {
    if (isRoom(entity) || furnitureSpec(entity)?.part) continue;
    assert.equal(shellBlock(shell, footprint(entity), ["door", "fixture"]), null, `${entity.k} at ${entity.x}, ${entity.y}`);
    assert.ok(inOutline(shell, [entity.x, entity.y]), `${entity.k} left the outline`);
  }
}

describe("floor shape as a drawn building", () => {
  it("keeps rectangles on the brief planner", () => {
    assert.equal(boxShape("rect"), true);
    assert.equal(boxShape("L"), false);
    assert.equal(shapedFloor(brief, "rect"), null);
  });

  it("scales an L outline to the length and width box", () => {
    const shell = shellFromFloorShape("L", brief.W, brief.D);
    assert.equal(shell.W, brief.W);
    assert.equal(shell.D, brief.D);
    assert.ok(shell.outline[0].length >= 6);
    assert.ok(shell.gross < brief.W * brief.D * 0.85);
    assert.ok(shell.gross > brief.W * brief.D * 0.55);
    assert.ok(shell.doors.some((door) => door.kind === "entry"));
    assert.ok(shell.walls.length >= 6);
  });

  it("keeps a courtyard open in the middle of the floor", () => {
    const shell = shellFromFloorShape("court", brief.W, brief.D);
    const hole = shell.rooms.find((room) => room.kind === "shaft");
    assert.ok(hole);
    assert.ok(shell.rooms[0].holes.length);
    assert.equal(pointInPolygon([brief.W / 2, brief.D / 2], hole!.ring), true);
    assert.equal(shellBlock(shell, [[brief.W / 2 - 0.2, brief.D / 2 - 0.2], [brief.W / 2 + 0.2, brief.D / 2 - 0.2], [brief.W / 2 + 0.2, brief.D / 2 + 0.2], [brief.W / 2 - 0.2, brief.D / 2 + 0.2]]), "lift");
  });

  it("plans rooms and desks inside an L floor", () => {
    const source = shapedFloor(brief, "L")!;
    const planned = compliantPlan({ ...brief, cab: 2, meet: 2, booth: 1 } as Brief, "B", source, 0, defaultContext());
    assert.ok(planned.shell);
    assert.ok(planned.ents.some(isRoom));
    inside(planned);
    const missing = [brief.W * 0.8, brief.D * 0.2];
    assert.equal(inOutline(planned.shell!, missing as [number, number]), false);
    assert.ok(!planned.ents.some((entity) => !isRoom(entity) && Math.hypot(entity.x - missing[0], entity.y - missing[1]) < 0.8));
  });

  it("uses the chosen shape when the studio generates options", () => {
    const rect = generateStudioLayouts(brief, { look, rates: {}, building: undefined }, 0);
    assert.equal(rect.B.shell, undefined);
    const shaped = generateStudioLayouts(brief, { look, rates: {}, building: undefined }, 0, null, "L");
    assert.ok(shaped.A.shell);
    assert.ok(shaped.B.shell);
    inside(shaped.B);
    const round = generateStudioLayouts(brief, { look, rates: {}, building: undefined }, 0, null, "round");
    inside(round.B);
    assert.ok(round.B.shell!.outline[0].length > 20);
  });

  it("plans a curved floor as a core with washrooms and clear ways", () => {
    for (const shape of ["round", "semi", "bow", "cave"] as const) {
      const sized = studioBrief(shape);
      const source = shapedFloor(sized, shape)!;
      const planned = compliantPlan(sized, "B", source, 0, defaultContext());
      inside(planned);
      const rooms = planned.ents.filter(isRoom);
      assert.ok(rooms.some((room) => room.k === "reception"), `${shape} has reception`);
      assert.ok(rooms.some((room) => room.k === "menwc"), `${shape} has a men's washroom`);
      assert.ok(rooms.some((room) => room.k === "womenwc"), `${shape} has a women's washroom`);
      assert.ok(rooms.some((room) => room.k === "meeting" || room.k === "board"), `${shape} has a meeting room`);
      assert.ok(planned.ents.some((entity) => entity.k === "desk" || entity.k === "bench"), `${shape} has desks`);
      const fails = evaluateCompliance(planned, defaultContext()).results.filter((result) => result.status === "fail");
      assert.deepEqual(fails.map((result) => result.topic), [], `${shape} meets the building guidelines`);
    }
    const circle = studioBrief("round");
    for (const option of ["A", "C"] as const) {
      const planned = compliantPlan(circle, option, shapedFloor(circle, "round")!, 0, defaultContext());
      inside(planned);
      assert.ok(planned.ents.some((entity) => entity.k === "meeting" || entity.k === "board"), `round ${option} has a meeting room`);
      const fails = evaluateCompliance(planned, defaultContext()).results.filter((result) => result.status === "fail");
      assert.deepEqual(fails.map((result) => result.topic), [], `round ${option} meets the building guidelines`);
    }
    const cave = studioBrief("cave");
    const premium = compliantPlan(cave, "C", shapedFloor(cave, "cave")!, 0, defaultContext());
    inside(premium);
    const caveFails = evaluateCompliance(premium, defaultContext()).results.filter((result) => result.status === "fail");
    assert.deepEqual(caveFails.map((result) => result.topic), [], "cave C meets the building guidelines");
    const ell = shellFromFloorShape("L", brief.W, brief.D);
    const entry = ell.doors.find((door) => door.kind === "entry")!;
    assert.ok(entry.at[0] > 2 && entry.at[0] < brief.W - 2, "the L entry sits on the long front wall, clear of the corners");
  });
});
