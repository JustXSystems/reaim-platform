import { drawingFromDatabase, type CadDatabase } from "./cadDatabase";

type LibreDwgInstance = {
  dwg_read_data(fileContent: string | ArrayBuffer, fileType: number): number | undefined;
  convert(data: number): CadDatabase;
  dwg_free(data: number): void;
};

type LibreDwgModule = {
  LibreDwg: {
    create(filepath?: string): Promise<LibreDwgInstance>;
  };
};

let loading: Promise<LibreDwgInstance> | null = null;

function wasmDirectory() {
  if (typeof process !== "undefined" && process.versions?.node) {
    return `${process.cwd().replace(/\\/g, "/")}/node_modules/@mlightcad/libredwg-web/wasm`;
  }
  return "/vendor/libredwg";
}

function looksLikeDwg(bytes: ArrayBuffer) {
  if (bytes.byteLength < 6) return false;
  const header = String.fromCharCode(...new Uint8Array(bytes, 0, 6));
  return /^AC10\d\d$/.test(header);
}

async function loadLibreDwg() {
  const loaded = (await import("@mlightcad/libredwg-web")) as LibreDwgModule & { default?: LibreDwgModule };
  const LibreDwg = loaded.LibreDwg ?? loaded.default?.LibreDwg;
  if (!LibreDwg?.create) {
    throw new Error("This DWG could not be opened. Export it as DXF or PDF, then import that.");
  }
  return LibreDwg.create(wasmDirectory());
}

async function libreDwg() {
  if (!loading) {
    loading = loadLibreDwg().catch((error) => {
      loading = null;
      throw error;
    });
  }
  return loading;
}

export async function readDwg(bytes: ArrayBuffer) {
  if (!looksLikeDwg(bytes)) {
    throw new Error("This DWG could not be opened. Export it as DXF or PDF, then import that.");
  }
  try {
    const libredwg = await libreDwg();
    const pointer = libredwg.dwg_read_data(bytes, 0);
    if (!pointer) {
      throw new Error("This DWG could not be opened. Export it as DXF or PDF, then import that.");
    }
    try {
      return drawingFromDatabase(libredwg.convert(pointer));
    } finally {
      libredwg.dwg_free(pointer);
    }
  } catch (error) {
    if (error instanceof Error && /DWG could not be opened|No lines were found/.test(error.message)) throw error;
    throw new Error("This DWG could not be opened. Export it as DXF or PDF, then import that.", { cause: error });
  }
}
