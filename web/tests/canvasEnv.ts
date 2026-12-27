import { createCanvas } from "@napi-rs/canvas";

const root = globalThis as typeof globalThis & {
  document?: Document;
  window?: typeof globalThis;
  location?: { href: string };
  requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  cancelAnimationFrame?: (handle: number) => void;
};

if (!root.document) {
  root.document = {
    createElement(tag: string) {
      if (tag !== "canvas") throw new Error(`Unsupported element ${tag}`);
      return createCanvas(1, 1) as unknown as HTMLCanvasElement;
    },
  } as Document;
}

if (!root.window) {
  (root as { window: unknown }).window = root;
  (root as { location: { href: string } }).location = { href: "http://127.0.0.1:3005/studio" };
  root.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 0) as unknown as number;
  root.cancelAnimationFrame = (handle) => clearTimeout(handle);
}

export async function canvasFromImage(file: string) {
  const { loadImage } = await import("@napi-rs/canvas");
  const image = await loadImage(file);
  const canvas = createCanvas(image.width, image.height);
  canvas.getContext("2d").drawImage(image, 0, 0);
  return canvas as unknown as HTMLCanvasElement;
}

export async function canvasFromPdf(file: string) {
  const { readFileSync } = await import("node:fs");
  const { createCanvas } = await import("@napi-rs/canvas");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(readFileSync(file));
  const document = await pdfjs.getDocument({ data, disableWorker: true } as never).promise;
  const page = await document.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const scale = 3200 / Math.max(base.width, base.height, 1);
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)));
  await page.render({ canvasContext: canvas.getContext("2d") as unknown as CanvasRenderingContext2D, viewport, canvas: canvas as unknown as HTMLCanvasElement }).promise;
  return canvas as unknown as HTMLCanvasElement;
}

export async function croppedCanvas(file: string, crop: [number, number, number, number]) {
  const { loadImage } = await import("@napi-rs/canvas");
  const image = await loadImage(file);
  return cropCanvas(image, crop);
}

export function cropCanvas(source: { width: number; height: number }, crop: [number, number, number, number]) {
  const canvas = createCanvas(Math.max(1, Math.round(crop[2])), Math.max(1, Math.round(crop[3])));
  canvas.getContext("2d").drawImage(source as never, crop[0], crop[1], crop[2], crop[3], 0, 0, canvas.width, canvas.height);
  return canvas as unknown as HTMLCanvasElement;
}
