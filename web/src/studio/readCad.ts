import { readDwg } from "./importDwg";
import { readDxf } from "./importDxf";

export type CadFormat = "dwg" | "dxf";
/** What the reader is busy with, in order. */
export type CadStage = "loading" | "opening" | "sorting" | "building" | "drawing";
/** A drawing with its preview already encoded, so nothing heavy is left for the page to do. */
export type CadDrawing = Omit<Awaited<ReturnType<typeof readDwg>>, "canvas"> & { src: string; width: number; height: number };

export type CadRequest = { type: "warm" } | { type: "read"; file: File; format: CadFormat; quality: number };
export type CadReply = { type: "stage"; stage: CadStage } | { type: "done"; drawing: CadDrawing } | { type: "failed"; message: string };

/** Reads a drawing wherever it is called, in the worker or on the page. */
export async function readCad(file: File, format: CadFormat, onStage: (stage: CadStage) => void) {
  if (format === "dwg") return readDwg(await file.arrayBuffer(), onStage);
  onStage("opening");
  return readDxf(await file.text(), onStage);
}
