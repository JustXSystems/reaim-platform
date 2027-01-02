import { asset } from "@/lib/paths";
import { readCadFile, type CadDrawing, type CadFormat, type CadStage } from "./cadFile";
import { rotateCadModel, type CadModel } from "./cadModel";
import { cadLabels, readImageLabels, readImageReading, readPdfLabels, readPdfSize, type PlanLabel } from "./planLabels";
import { guessFloorCrop } from "./tracePlan";

export const MAX_RASTER = 3200;
export const RASTER_QUALITY = 0.94;

export function fitReadingSize(width: number, height: number) {
  const scale = Math.min(1, MAX_RASTER / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
}

export function pdfReadingScale(width: number, height: number) {
  return MAX_RASTER / Math.max(width, height, 1);
}

function encodeRaster(canvas: HTMLCanvasElement) {
  return canvas.toDataURL("image/jpeg", RASTER_QUALITY);
}

function rasterize(source: CanvasImageSource, width: number, height: number) {
  const size = fitReadingSize(width, height);
  const canvas = window.document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingEnabled = size.scale < 1;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, size.width, size.height);
  return { src: encodeRaster(canvas), width: canvas.width, height: canvas.height, canvas };
}

export type CropBox = [number, number, number, number];

export type ImportedPlan = {
  name: string;
  src: string;
  width: number;
  height: number;
  suggestedWidth?: number;
  suggestedDepth?: number;
  catalogDepth?: number;
  scaleNote?: string;
  page: number;
  pages: number;
  pdf?: ArrayBuffer;
  crop: CropBox;
  labels?: PlanLabel[];
  cropLocked?: boolean;
  unread?: boolean;
  cad?: CadModel;
};

async function withCrop(plan: Omit<ImportedPlan, "crop"> & { crop?: CropBox }, reading?: HTMLCanvasElement | string): Promise<ImportedPlan> {
  const crop = plan.crop ?? (await guessFloorCrop(plan.src, plan.width, plan.height));
  let labels = plan.labels;
  let suggestedWidth = plan.suggestedWidth;
  let suggestedDepth = plan.suggestedDepth;
  try {
    if (plan.pdf) {
      if (!labels?.length) labels = await readPdfLabels(plan.pdf, plan.page, plan.width, plan.height);
      const size = await readPdfSize(plan.pdf, plan.page);
      suggestedWidth ??= size.width;
      suggestedDepth ??= size.depth;
    } else if (!labels?.length || !suggestedWidth) {
      const imageReading = await readImageReading(reading ?? plan.src);
      if (!labels?.length) labels = imageReading.labels;
      suggestedWidth ??= imageReading.size.width;
      suggestedDepth ??= imageReading.size.depth;
    } else if (!labels?.length) {
      labels = await readImageLabels(reading ?? plan.src);
    }
  } catch {
    labels ??= [];
  }
  const cropLocked = plan.cropLocked ?? (crop[2] < plan.width * 0.98 || crop[3] < plan.height * 0.98);
  const unread = !(labels && labels.length) && !(suggestedWidth && suggestedWidth >= 2);
  return { ...plan, labels, suggestedWidth, suggestedDepth, crop: [crop[0], crop[1], crop[2], crop[3]], cropLocked, unread };
}

export async function renderPdfPage(pdf: ArrayBuffer, pageNumber: number) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = asset("/vendor/pdfjs/pdf.worker.min.mjs");
  const document = await pdfjs.getDocument({ data: pdf.slice(0) }).promise;
  const page = await document.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const scale = pdfReadingScale(base.width, base.height);
  const viewport = page.getViewport({ scale });
  const canvas = window.document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  await page.render({ canvas, canvasContext: context, viewport }).promise;
  const pages = document.numPages;
  return { src: encodeRaster(canvas), width: canvas.width, height: canvas.height, pages };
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
    src: encodeRaster(canvas),
    width: canvas.width,
    height: canvas.height,
    crop: [plan.height - y - h, x, h, w],
    suggestedWidth: plan.suggestedDepth ?? plan.suggestedWidth,
    suggestedDepth: plan.suggestedWidth ?? plan.suggestedDepth,
    labels: plan.labels?.map((label) => ({ ...label, x: plan.height - label.y, y: label.x })),
    cropLocked: plan.cropLocked,
    unread: plan.unread,
    cad: plan.cad ? rotateCadModel(plan.cad) : undefined,
  };
}

function fromCad(name: string, drawing: CadDrawing) {
  return withCrop({
    name,
    src: drawing.src,
    width: drawing.width,
    height: drawing.height,
    suggestedWidth: drawing.widthMetres,
    suggestedDepth: drawing.cad.D,
    page: 1,
    pages: 1,
    labels: cadLabels(drawing.labels),
    // The floor itself, without the blank margin around it, so one drawn metre stays one metre.
    crop: drawing.plate,
    cropLocked: true,
    cad: drawing.cad,
  });
}

/** CAD drawings are read piece by piece in a worker. Pictures and PDFs are opened whole by the page. */
const MOST_CAD = 100 * 1024 * 1024;
const MOST_PICTURE = 40_000_000;

/** Says why a file is too large to open, or nothing when it is fine. */
export function tooLarge(size: number, cad: boolean) {
  if (cad) return size > MOST_CAD ? "This drawing is over 100 MB. Purge it or save only the floor you need, then import that." : null;
  return size > MOST_PICTURE ? "This file is over 40 MB. Export a smaller PDF or image, or import the DWG or DXF." : null;
}

export function cadFormat(name: string, type: string): CadFormat | null {
  if (/\.dwg$/i.test(name) || type === "image/vnd.dwg" || type === "application/acad") return "dwg";
  return /\.dxf$/i.test(name) ? "dxf" : null;
}

export type FloorPlanPreview = {
  src: string;
  width: number;
  height: number;
  suggestedWidth?: number;
  suggestedDepth?: number;
  release?: () => void;
};

const PLAN_FILE = /\.(dwg|pdf|dxf|svg|png|jpe?g|webp)$/i;

function cancelled(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("The import was cancelled.", "AbortError");
}

function pictureFile(file: File) {
  const name = file.name.toLowerCase();
  return PLAN_FILE.test(name) || file.type === "application/pdf" || file.type.startsWith("image/") || Boolean(cadFormat(file.name, file.type));
}

async function decodePicture(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return { width: image.naturalWidth || 1600, height: image.naturalHeight || 1000 };
}

/** A picture of the selected drawing, without tracing walls or reading room names. */
export async function previewFloorPlan(file: File, options: { onStage?: (stage: CadStage) => void; signal?: AbortSignal } = {}): Promise<FloorPlanPreview> {
  cancelled(options.signal);
  const name = file.name.toLowerCase();
  if (/\.(rvt|ifc|skp)$/.test(name)) throw new Error("This format cannot be opened here. Export it as DWG, DXF, or PDF, then import that.");
  if (!pictureFile(file)) throw new Error("Use a DWG, DXF, PDF, PNG, JPEG, WebP, or SVG floor plan.");
  const format = cadFormat(file.name, file.type);
  const refused = tooLarge(file.size, Boolean(format));
  if (refused) throw new Error(refused);
  if (format) {
    const drawing = await readCadFile(file, format, RASTER_QUALITY, options);
    cancelled(options.signal);
    return { src: drawing.src, width: drawing.width, height: drawing.height, suggestedWidth: drawing.widthMetres, suggestedDepth: drawing.cad.D };
  }
  if (/\.pdf$/.test(name) || file.type === "application/pdf") {
    options.onStage?.("opening");
    const pdf = await file.arrayBuffer();
    cancelled(options.signal);
    try {
      options.onStage?.("drawing");
      const rendered = await renderPdfPage(pdf, 1);
      cancelled(options.signal);
      return { src: rendered.src, width: rendered.width, height: rendered.height };
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      const message = error instanceof Error ? error.message : "";
      if (/password/i.test(message) || (error as { name?: string }).name === "PasswordException") {
        throw new Error("This PDF is password-protected. Remove the password, then import it again.");
      }
      throw new Error("This PDF could not be opened. Export a simpler PDF or an image, then import that.");
    }
  }
  options.onStage?.("opening");
  const url = URL.createObjectURL(file);
  try {
    const size = await decodePicture(url);
    cancelled(options.signal);
    options.onStage?.("drawing");
    return { src: url, width: size.width, height: size.height, release: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Error(/\.(svg)$/.test(name) || file.type === "image/svg+xml" ? "This SVG could not be opened. Export it as PDF or PNG, then import that." : "This image could not be opened. Use a DWG, DXF, PDF, PNG, JPEG, WebP, or SVG floor plan.");
  }
}

export async function readFloorPlan(file: File, options: { onStage?: (stage: CadStage) => void; signal?: AbortSignal } = {}): Promise<ImportedPlan> {
  const name = file.name.toLowerCase();
  if (/\.(rvt|ifc|skp)$/.test(name)) throw new Error("This format cannot be opened here. Export it as DWG, DXF, or PDF, then import that.");
  const format = cadFormat(file.name, file.type);
  const refused = tooLarge(file.size, Boolean(format));
  if (refused) throw new Error(refused);
  if (format) return fromCad(file.name, await readCadFile(file, format, RASTER_QUALITY, options));
  if (/\.pdf$/.test(name) || file.type === "application/pdf") {
    options.onStage?.("opening");
    const pdf = await file.arrayBuffer();
    try {
      options.onStage?.("drawing");
      const rendered = await renderPdfPage(pdf, 1);
      options.onStage?.("building");
      return withCrop({
        name: file.name,
        src: rendered.src,
        width: rendered.width,
        height: rendered.height,
        page: 1,
        pages: rendered.pages,
        pdf,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (/password/i.test(message) || (error as { name?: string }).name === "PasswordException") {
        throw new Error("This PDF is password-protected. Remove the password, then import it again.");
      }
      throw new Error("This PDF could not be opened. Export a simpler PDF or an image, then import that.");
    }
  }
  if (/\.svg$/.test(name) || file.type === "image/svg+xml") {
    options.onStage?.("opening");
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      options.onStage?.("drawing");
      const width = image.naturalWidth || 1600;
      const height = image.naturalHeight || 1000;
      const raster = rasterize(image, width, height);
      return withCrop(
        {
          name: file.name,
          src: raster.src,
          width: raster.width,
          height: raster.height,
          page: 1,
          pages: 1,
        },
        raster.canvas,
      );
    } catch {
      throw new Error("This SVG could not be opened. Export it as PDF or PNG, then import that.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  try {
    options.onStage?.("opening");
    const bitmap = await createImageBitmap(file);
    options.onStage?.("drawing");
    const raster = rasterize(bitmap, bitmap.width, bitmap.height);
    bitmap.close();
    options.onStage?.("building");
    return withCrop(
      {
        name: file.name,
        src: raster.src,
        width: raster.width,
        height: raster.height,
        page: 1,
        pages: 1,
      },
      raster.canvas,
    );
  } catch {
    throw new Error("This image could not be opened. Use a DWG, DXF, PDF, PNG, JPEG, WebP, or SVG floor plan.");
  }
}
