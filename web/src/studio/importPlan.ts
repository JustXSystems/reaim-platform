import { readDxf } from "./importDxf";
import { inkBounds } from "./tracePlan";

export type CropBox = [number, number, number, number];

export type ImportedPlan = {
  name: string;
  src: string;
  width: number;
  height: number;
  suggestedWidth?: number;
  page: number;
  pages: number;
  pdf?: ArrayBuffer;
  crop: CropBox;
};

async function withCrop(plan: Omit<ImportedPlan, "crop">): Promise<ImportedPlan> {
  const crop = await inkBounds(plan.src, plan.width, plan.height);
  return { ...plan, crop: [crop[0], crop[1], crop[2], crop[3]] };
}

export async function renderPdfPage(pdf: ArrayBuffer, pageNumber: number) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.min.mjs";
  const document = await pdfjs.getDocument({ data: pdf.slice(0) }).promise;
  const page = await document.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1.4 });
  const canvas = window.document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport }).promise;
  const pages = document.numPages;
  return { src: canvas.toDataURL("image/jpeg", 0.85), width: canvas.width, height: canvas.height, pages };
}

export async function rotateImported(plan: ImportedPlan): Promise<ImportedPlan> {
  const image = new Image();
  image.src = plan.src;
  await image.decode();
  const canvas = window.document.createElement("canvas");
  canvas.width = plan.height;
  canvas.height = plan.width;
  const context = canvas.getContext("2d")!;
  context.translate(canvas.width, 0);
  context.rotate(Math.PI / 2);
  context.drawImage(image, 0, 0);
  const [x, y, w, h] = plan.crop;
  return {
    ...plan,
    src: canvas.toDataURL("image/jpeg", 0.85),
    width: canvas.width,
    height: canvas.height,
    crop: [plan.height - y - h, x, h, w],
  };
}

export async function readFloorPlan(file: File): Promise<ImportedPlan> {
  const name = file.name.toLowerCase();
  if (file.size > 40_000_000) throw new Error("This file is over 40 MB. Export a smaller PDF or image.");
  if (/\.(dwg|rvt|ifc|skp)$/.test(name)) throw new Error("This format cannot be opened here. Export it as DXF or PDF, then import that.");
  if (/\.dxf$/.test(name)) {
    const drawing = readDxf(await file.text());
    return withCrop({
      name: file.name,
      src: drawing.canvas.toDataURL("image/jpeg", 0.85),
      width: drawing.canvas.width,
      height: drawing.canvas.height,
      suggestedWidth: drawing.widthMetres,
      page: 1,
      pages: 1,
    });
  }
  if (/\.pdf$/.test(name) || file.type === "application/pdf") {
    const pdf = await file.arrayBuffer();
    const rendered = await renderPdfPage(pdf, 1);
    return withCrop({
      name: file.name,
      src: rendered.src,
      width: rendered.width,
      height: rendered.height,
      page: 1,
      pages: rendered.pages,
      pdf,
    });
  }
  const bitmap = await createImageBitmap(file);
  const canvas = window.document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  return withCrop({
    name: file.name,
    src: canvas.toDataURL("image/jpeg", 0.85),
    width: canvas.width,
    height: canvas.height,
    page: 1,
    pages: 1,
  });
}
