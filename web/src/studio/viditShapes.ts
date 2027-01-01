const arc = (cx: number, cy: number, rx: number, ry: number, a: number, b: number, n: number) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = ((a + ((b - a) * i) / n) * Math.PI) / 180;
    return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)] as [number, number];
  });

export type FloorShapeId =
  | "rect"
  | "square"
  | "long"
  | "L"
  | "U"
  | "T"
  | "H"
  | "Z"
  | "plus"
  | "court"
  | "notch"
  | "bevel"
  | "trap"
  | "para"
  | "tri"
  | "bow"
  | "cave"
  | "semi"
  | "round"
  | "hex"
  | "oct";

export const FLOOR_SHAPES: Record<FloorShapeId, { name: string; ratio: number; loops: Array<Array<[number, number]>> }> = {
  rect: { name: "Rectangle", ratio: 1.6, loops: [[[0, 0], [1, 0], [1, 1], [0, 1]]] },
  square: { name: "Square", ratio: 1, loops: [[[0, 0], [1, 0], [1, 1], [0, 1]]] },
  long: { name: "Long rectangle", ratio: 2.6, loops: [[[0, 0], [1, 0], [1, 1], [0, 1]]] },
  L: { name: "L shape", ratio: 1.3, loops: [[[0, 0], [0.45, 0], [0.45, 0.5], [1, 0.5], [1, 1], [0, 1]]] },
  U: { name: "U shape", ratio: 1.6, loops: [[[0, 0], [0.32, 0], [0.32, 0.5], [0.68, 0.5], [0.68, 0], [1, 0], [1, 1], [0, 1]]] },
  T: { name: "T shape", ratio: 1.3, loops: [[[0, 0], [1, 0], [1, 0.5], [0.7, 0.5], [0.7, 1], [0.3, 1], [0.3, 0.5], [0, 0.5]]] },
  H: { name: "H shape", ratio: 1.3, loops: [[[0, 0], [0.34, 0], [0.34, 0.3], [0.66, 0.3], [0.66, 0], [1, 0], [1, 1], [0.66, 1], [0.66, 0.7], [0.34, 0.7], [0.34, 1], [0, 1]]] },
  Z: { name: "Z shape / stepped", ratio: 1.6, loops: [[[0, 0], [0.65, 0], [0.65, 0.45], [1, 0.45], [1, 1], [0.35, 1], [0.35, 0.55], [0, 0.55]]] },
  plus: { name: "Plus / cross", ratio: 1, loops: [[[0.3, 0], [0.7, 0], [0.7, 0.3], [1, 0.3], [1, 0.7], [0.7, 0.7], [0.7, 1], [0.3, 1], [0.3, 0.7], [0, 0.7], [0, 0.3], [0.3, 0.3]]] },
  court: { name: "Courtyard (open centre)", ratio: 1.3, loops: [[[0, 0], [1, 0], [1, 1], [0, 1]], [[0.34, 0.36], [0.66, 0.36], [0.66, 0.64], [0.34, 0.64]]] },
  notch: { name: "Corner cut-out", ratio: 1.6, loops: [[[0, 0], [0.75, 0], [0.75, 0.35], [1, 0.35], [1, 1], [0, 1]]] },
  bevel: { name: "Angled corner", ratio: 1.6, loops: [[[0, 0], [0.75, 0], [1, 0.4], [1, 1], [0, 1]]] },
  trap: { name: "Trapezium", ratio: 1.6, loops: [[[0.2, 0], [0.8, 0], [1, 1], [0, 1]]] },
  para: { name: "Slanted (parallelogram)", ratio: 2, loops: [[[0.2, 0], [1, 0], [0.8, 1], [0, 1]]] },
  tri: { name: "Triangle / wedge", ratio: 1.3, loops: [[[0, 0], [1, 1], [0, 1]]] },
  bow: { name: "Curved front (outward)", ratio: 1.6, loops: [[[0, 0], [1, 0], ...arc(0.5, 0.7, 0.5, 0.3, 0, 180, 28)]] },
  cave: { name: "Curved in (concave)", ratio: 1.6, loops: [[[0, 0], [1, 0], [1, 1], ...arc(0.5, 1, 0.42, 0.32, 0, -180, 28), [0, 1]]] },
  semi: { name: "Semicircle", ratio: 2, loops: [arc(0.5, 0, 0.5, 1, 0, 180, 40)] },
  round: { name: "Circle / oval", ratio: 1, loops: [arc(0.5, 0.5, 0.5, 0.5, 0, 360, 56).slice(0, -1)] },
  hex: { name: "Hexagon", ratio: 1.15, loops: [[[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]]] },
  oct: { name: "Octagon", ratio: 1, loops: [[[0.29, 0], [0.71, 0], [1, 0.29], [1, 0.71], [0.71, 1], [0.29, 1], [0, 0.71], [0, 0.29]]] },
};

export const FLOOR_SHAPE_IDS = Object.keys(FLOOR_SHAPES) as FloorShapeId[];

export function floorShapeOf(id: string): FloorShapeId {
  return id in FLOOR_SHAPES ? (id as FloorShapeId) : "rect";
}

/** Empty until the user picks a shape. Unknown values stay blank instead of becoming a rectangle. */
export function chosenShape(id: string | null | undefined): FloorShapeId | "" {
  return id && id in FLOOR_SHAPES ? (id as FloorShapeId) : "";
}

function loopArea(loop: Array<[number, number]>) {
  let area = 0;
  for (let i = 0; i < loop.length; i++) {
    const [x1, y1] = loop[i];
    const [x2, y2] = loop[(i + 1) % loop.length];
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area) / 2;
}

/** Share of the length × width box that the outline actually covers. */
export function shapeFill(id: string) {
  const loops = FLOOR_SHAPES[floorShapeOf(id)].loops;
  return Math.max(0.05, loops.reduce((sum, loop, index) => sum + (index ? -1 : 1) * loopArea(loop), 0));
}

export function shapeOutline(id: string, width = 40, height = 40) {
  const shape = FLOOR_SHAPES[chosenShape(id) || "rect"];
  return shape.loops
    .map((loop) => loop.map(([x, y], index) => `${index ? "L" : "M"}${(x * width).toFixed(2)} ${(y * height).toFixed(2)}`).join("") + "Z")
    .join("");
}

export function shapeIconSvg(id: string) {
  if (!chosenShape(id)) return `<svg viewBox="-1 -1 42 42" aria-hidden="true"></svg>`;
  return `<svg viewBox="-1 -1 42 42" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" fill-rule="evenodd" d="${shapeOutline(id)}"/></svg>`;
}
