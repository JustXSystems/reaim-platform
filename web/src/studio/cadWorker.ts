/// <reference lib="webworker" />
import { warmDwg } from "./importDwg";
// The page side is not imported here, because it starts this worker and the bundler would follow that in a circle.
import { readCad, type CadReply, type CadRequest } from "./readCad";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const reply = (message: CadReply) => scope.postMessage(message);

scope.onmessage = async ({ data }: MessageEvent<CadRequest>) => {
  if (data.type === "warm") {
    // A failed download is reported when a drawing is opened, not while nobody is waiting for it.
    await warmDwg().catch(() => {});
    return;
  }
  try {
    const { canvas, ...drawing } = await readCad(data.file, data.format, (stage) => reply({ type: "stage", stage }));
    reply({ type: "stage", stage: "drawing" });
    const blob = await (canvas as unknown as OffscreenCanvas).convertToBlob({ type: "image/jpeg", quality: data.quality });
    reply({ type: "done", drawing: { ...drawing, src: new FileReaderSync().readAsDataURL(blob), width: canvas.width, height: canvas.height } });
  } catch (error) {
    reply({ type: "failed", message: error instanceof Error ? error.message : "This file could not be opened." });
  }
};
