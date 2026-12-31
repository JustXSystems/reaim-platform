import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { formatArea, formatLength, formatSize, liveRing, pixelsPerMetre, rulerStep, rulerTicks, sketchReading, zoomHint } from "../src/studio/sketchMeasure";

const room: Array<[number, number]> = [
  [0, 0],
  [4, 0],
  [4, 3],
];

describe("draw room live measurement", () => {
  test("reads every side, the live edge, the closing length, and the area", () => {
    const reading = sketchReading(room, [0, 3]);
    assert.equal(reading.sides.filter((side) => !side.close).length, 3);
    assert.equal(reading.live, 4);
    assert.equal(reading.close, 3);
    assert.ok(Math.abs((reading.area ?? 0) - 12) < 1e-9);
    assert.equal(reading.width, 4);
    assert.equal(reading.depth, 3);
    assert.deepEqual(liveRing([[0, 0]], [0, 0]), [[0, 0]]);
  });

  test("keeps the same metre length at every zoom, and changes only the readout", () => {
    const metres = 4.25;
    assert.equal(formatLength(metres, 0.05), "4.25 m");
    assert.equal(formatLength(metres, 0.02), "4.25 m");
    assert.equal(formatLength(metres, 0.008), "4,250 mm");
    assert.equal(formatArea(12.4, 0.05), "12.4 m²");
    assert.equal(formatArea(12.4, 0.02), "12.40 m²");
    assert.equal(formatSize(4.25, 3, 0.008), "4,250 mm × 3,000 mm");
    assert.ok(pixelsPerMetre(0.008) > pixelsPerMetre(0.05));
  });

  test("adds a finer ruler as the plan is zoomed in", () => {
    assert.equal(rulerStep(0.05), 0);
    assert.equal(rulerStep(0.03), 1);
    assert.equal(rulerStep(0.015), 0.5);
    assert.equal(rulerStep(0.008), 0.1);
    const ticks = rulerTicks([0, 0], [4, 0], 1);
    assert.deepEqual(
      ticks.map((tick) => tick.x),
      [1, 2, 3],
    );
    assert.ok(ticks.every((tick) => tick.major));
    assert.equal(zoomHint(0.05), "Metres at this zoom");
    assert.equal(zoomHint(0.008), "Ruler view · millimetres");
  });
});
