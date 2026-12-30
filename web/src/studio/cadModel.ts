import { isDoorLayer, isWallHatchLayer, type Point } from "./cadDraw";

export type CadPathModel = {
  kind: "wall" | "open" | "fine";
  layer: string;
  points: Point[];
};

export type CadLabelModel = {
  text: string;
  x: number;
  y: number;
};

export type CadHatchModel = {
  layer: string;
  ring: Point[];
};

export type CadModel = {
  W: number;
  D: number;
  paths: CadPathModel[];
  labels: CadLabelModel[];
  hatches?: CadHatchModel[];
};

export function scaleCadModel(cad: CadModel, W: number, D: number): CadModel {
  if (!cad.W || !cad.D || (Math.abs(cad.W - W) < 0.001 && Math.abs(cad.D - D) < 0.001)) {
    return { ...cad, W, D };
  }
  const sx = W / cad.W;
  const sy = D / cad.D;
  return {
    W,
    D,
    paths: cad.paths.map((path) => ({
      ...path,
      points: path.points.map(([x, y]) => [x * sx, y * sy] as Point),
    })),
    labels: cad.labels.map((label) => ({ ...label, x: label.x * sx, y: label.y * sy })),
    hatches: cad.hatches?.map((hatch) => ({
      ...hatch,
      ring: hatch.ring.map(([x, y]) => [x * sx, y * sy] as Point),
    })),
  };
}

export function rotateCadModel(cad: CadModel): CadModel {
  return {
    W: cad.D,
    D: cad.W,
    paths: cad.paths.map((path) => ({
      ...path,
      points: path.points.map(([x, y]) => [cad.D - y, x] as Point),
    })),
    labels: cad.labels.map((label) => ({ ...label, x: cad.D - label.y, y: label.x })),
    hatches: cad.hatches?.map((hatch) => ({
      ...hatch,
      ring: hatch.ring.map(([x, y]) => [cad.D - y, x] as Point),
    })),
  };
}

export function structuralCadPaths(cad: CadModel) {
  return cad.paths.filter((path) => {
    if (path.points.length < 2) return false;
    if (path.kind === "wall") return true;
    if (/glaz|glass/i.test(path.layer) && !isDoorLayer(path.layer)) return true;
    return isDoorLayer(path.layer) && path.points.length <= 3;
  });
}

export function hatchEdgePaths(cad: CadModel) {
  return (cad.hatches ?? [])
    .filter((hatch) => hatch.ring.length >= 3 && isWallHatchLayer(hatch.layer))
    .map((hatch) => ({
      kind: "wall" as const,
      layer: hatch.layer,
      points: hatch.ring,
    }));
}
