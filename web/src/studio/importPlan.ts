import { readDxf } from "./importDxf";

export type ImportedPlan = {
  name: string;
  src: string;
  width: number;
  height: number;
  suggestedWidth?: number;
};

export async function readFloorPlan(file: File): Promise<ImportedPlan> {
  const name = file.name.toLowerCase();
  if (file.size > 40_000_000) throw new Error("This file is over 40 MB. Export a smaller PDF or image.");
  if (/\.(dwg|rvt|ifc|skp)$/.test(name)) throw new Error("This format cannot be opened here. Export it as DXF or PDF, then import that.");
  if (/\.dxf$/.test(name)) {
    const drawing = readDxf(await file.text());
    return {
      name: file.name,
      src: drawing.canvas.toDataURL("image/jpeg", 0.85),
      width: drawing.canvas.width,
      height: drawing.canvas.height,
      suggestedWidth: drawing.widthMetres,
    };
  }
  if (/\.pdf$/.test(name) || file.type === "application/pdf") {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
    const document = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const page = await document.getPage(1);
    const viewport = page.getViewport({ scale: 1.4 });
    const canvas = window.document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise;
    return { name: file.name, src: canvas.toDataURL("image/jpeg", 0.85), width: canvas.width, height: canvas.height };
  }
  const bitmap = await createImageBitmap(file);
  const canvas = window.document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  return { name: file.name, src: canvas.toDataURL("image/jpeg", 0.85), width: canvas.width, height: canvas.height };
}
