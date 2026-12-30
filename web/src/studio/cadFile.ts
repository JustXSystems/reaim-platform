import type { CadDrawing, CadFormat, CadReply, CadRequest, CadStage } from "./readCad";

export type { CadDrawing, CadFormat, CadStage };

export const CAD_STAGES: Record<CadStage, string> = {
  loading: "Getting the CAD reader ready",
  opening: "Opening the drawing",
  sorting: "Sorting its layers and blocks",
  building: "Finding walls, doors, and rooms",
  drawing: "Drawing the preview",
};

const TOO_BIG = "This drawing needs more memory than the browser can give it. Close other tabs, or purge the drawing in CAD and import it again.";

let spare: Worker | null = null;

function newWorker() {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return null;
  const worker = new Worker(new URL("./cadWorker.ts", import.meta.url), { type: "module" });
  worker.postMessage({ type: "warm" } satisfies CadRequest);
  return worker;
}

/** Downloads and compiles the CAD reader before the first drawing needs it. */
export function warmCadReader() {
  spare ??= newWorker();
}

/** Reads a drawing away from the page, so it stays responsive however large the file is. The file never leaves the computer. */
export async function readCadFile(file: File, format: CadFormat, quality: number, options: { onStage?: (stage: CadStage) => void; signal?: AbortSignal } = {}): Promise<CadDrawing> {
  const worker = spare ?? newWorker();
  spare = null;
  if (!worker) {
    const { readCad } = await import("./readCad");
    const { canvas, ...drawing } = await readCad(file, format, options.onStage ?? (() => {}));
    return { ...drawing, src: canvas.toDataURL("image/jpeg", quality), width: canvas.width, height: canvas.height };
  }
  try {
    return await new Promise<CadDrawing>((resolve, reject) => {
      const stop = () => reject(new DOMException("The import was cancelled.", "AbortError"));
      if (options.signal?.aborted) return stop();
      options.signal?.addEventListener("abort", stop, { once: true });
      worker.onmessage = ({ data }: MessageEvent<CadReply>) => {
        if (data.type === "stage") options.onStage?.(data.stage);
        else if (data.type === "done") resolve(data.drawing);
        else reject(new Error(data.message));
      };
      // Everything the reader expects to go wrong arrives as a message. What is left is running out of memory.
      worker.onerror = () => reject(new Error(TOO_BIG));
      worker.postMessage({ type: "read", file, format, quality } satisfies CadRequest);
    });
  } finally {
    // WebAssembly never gives memory back, so each drawing gets a reader of its own.
    worker.terminate();
    warmCadReader();
  }
}
