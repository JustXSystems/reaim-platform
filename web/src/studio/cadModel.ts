import type { CadArc, CadFitting, Point } from "./cadDraw";
import { scaleShell, turnShell, type Shell } from "./shell";

export type CadPathModel = {
  kind: "wall" | "open" | "fine";
  layer: string;
  points: Point[];
  /** Centre and radius when the CAD entity is a true arc, such as a door swing. */
  arc?: CadArc;
  /** Paths drawn by the same block share a group. */
  group?: number;
};

export type CadLabelModel = {
  text: string;
  x: number;
  y: number;
  /** Printed text height in metres. */
  size?: number;
  layer?: string;
};

export type CadHatchModel = {
  layer: string;
  ring: Point[];
  holes?: Point[][];
  solid?: boolean;
};

export type CadModel = {
  W: number;
  D: number;
  paths: CadPathModel[];
  labels: CadLabelModel[];
  hatches?: CadHatchModel[];
  fittings?: CadFitting[];
  /** The structure read from the drawing. Everything shown to the user comes from this. */
  shell?: Shell;
};

export function scaleCadModel(cad: CadModel, W: number, D: number): CadModel {
  if (!cad.W || !cad.D || (Math.abs(cad.W - W) < 0.001 && Math.abs(cad.D - D) < 0.001)) {
    return { ...cad, W, D };
  }
  const sx = W / cad.W;
  const sy = D / cad.D;
  return { ...mapCad(cad, ([x, y]) => [x * sx, y * sy], (sx + sy) / 2), W, D, shell: cad.shell && scaleShell(cad.shell, sx, sy) };
}

export function rotateCadModel(cad: CadModel): CadModel {
  return { ...mapCad(cad, ([x, y]) => [cad.D - y, x], 1), W: cad.D, D: cad.W, shell: cad.shell && turnShell(cad.shell) };
}

export function moveCadModel(cad: CadModel, dx: number, dy: number): CadModel {
  return mapCad(cad, ([x, y]) => [x + dx, y + dy], 1);
}

function mapCad(cad: CadModel, move: (point: Point) => Point, scale: number): CadModel {
  return {
    ...cad,
    paths: cad.paths.map((path) => {
      const next = { ...path, points: path.points.map(move) };
      if (path.arc) {
        const [x, y] = move([path.arc.x, path.arc.y]);
        next.arc = { x, y, r: path.arc.r * scale };
      }
      return next;
    }),
    labels: cad.labels.map((label) => {
      const [x, y] = move([label.x, label.y]);
      return { ...label, x, y, ...(label.size ? { size: label.size * scale } : {}) };
    }),
    hatches: cad.hatches?.map((hatch) => ({ ...hatch, ring: hatch.ring.map(move), ...(hatch.holes ? { holes: hatch.holes.map((hole) => hole.map(move)) } : {}) })),
    fittings: cad.fittings?.map((fitting) => ({ ...fitting, points: fitting.points.map(move) })),
  };
}
