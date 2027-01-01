import { asset } from "@/lib/paths";
import { drawingFromDatabase } from "./cadDatabase";
import { convertLean, type LibreDwgInstance } from "./dwgLean";

type LibreDwgModule = {
  LibreDwg: {
    create(filepath?: string): Promise<LibreDwgInstance>;
  };
};

const UNREADABLE = "This DWG could not be opened. Export it as DXF or PDF, then import that.";

let loading: Promise<LibreDwgInstance> | null = null;

function wasmDirectory() {
  if (typeof process !== "undefined" && process.versions?.node) {
    return `${process.cwd().replace(/\\/g, "/")}/node_modules/@mlightcad/libredwg-web/wasm`;
  }
  // The version is part of the address, so browsers can keep the file for good.
  return asset(`/vendor/libredwg/${process.env.NEXT_PUBLIC_LIBREDWG}`);
}

function looksLikeDwg(bytes: ArrayBuffer) {
  if (bytes.byteLength < 6) return false;
  const header = String.fromCharCode(...new Uint8Array(bytes, 0, 6));
  return /^AC10\d\d$/.test(header);
}

async function loadLibreDwg() {
  const loaded = (await import("@mlightcad/libredwg-web")) as unknown as LibreDwgModule & { default?: LibreDwgModule };
  const LibreDwg = loaded.LibreDwg ?? loaded.default?.LibreDwg;
  if (!LibreDwg?.create) throw new Error(UNREADABLE);
  return LibreDwg.create(wasmDirectory());
}

/** Loads the DWG reader once. */
export async function warmDwg() {
  if (!loading) {
    loading = loadLibreDwg().catch((error) => {
      loading = null;
      throw error;
    });
  }
  return loading;
}

/** LibreDWG reports unread custom classes as a warning. The drawing is still usable when a pointer comes back. */
const DWG_CRITICAL = 128;

function databaseOf(libredwg: LibreDwgInstance, bytes: ArrayBuffer, onStage: (stage: "opening" | "sorting") => void) {
  onStage("opening");
  const warn = console.warn;
  let openError = 0;
  console.warn = (...args: unknown[]) => {
    if (args[0] === "Open dwg file with error code:" && typeof args[1] === "number") {
      openError = args[1];
      return;
    }
    warn.apply(console, args);
  };
  let pointer: number | undefined;
  try {
    pointer = libredwg.dwg_read_data(bytes, 0);
  } finally {
    console.warn = warn;
  }
  if (!pointer) throw new Error(UNREADABLE);
  try {
    if (openError >= DWG_CRITICAL) throw new Error(UNREADABLE);
    onStage("sorting");
    return convertLean(libredwg, pointer);
  } finally {
    libredwg.dwg_free(pointer);
  }
}

export async function readDwg(bytes: ArrayBuffer, onStage: (stage: "loading" | "opening" | "sorting" | "building") => void = () => {}) {
  if (!looksLikeDwg(bytes)) throw new Error(UNREADABLE);
  try {
    onStage("loading");
    const database = databaseOf(await warmDwg(), bytes, onStage);
    onStage("building");
    return drawingFromDatabase(database);
  } catch (error) {
    if (error instanceof Error && /DWG could not be opened|No lines were found/.test(error.message)) throw error;
    throw new Error(UNREADABLE, { cause: error });
  }
}
