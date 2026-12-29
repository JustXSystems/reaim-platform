type LibreDwgModule = {
  LibreDwg: {
    create(filepath?: string): Promise<{
      dwg_write_dxf(fileContent: string | ArrayBuffer): Uint8Array | null;
    }>;
  };
};

let loading: Promise<Awaited<ReturnType<LibreDwgModule["LibreDwg"]["create"]>>> | null = null;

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

export async function dxfFromDwg(bytes: ArrayBuffer) {
  if (!looksLikeDwg(bytes)) {
    throw new Error("This DWG could not be opened. Export it as DXF or PDF, then import that.");
  }
  try {
    const libredwg = await libreDwg();
    const dxf = libredwg.dwg_write_dxf(bytes);
    if (!dxf?.length) {
      throw new Error("This DWG could not be opened. Export it as DXF or PDF, then import that.");
    }
    return new TextDecoder("windows-1252").decode(dxf);
  } catch (error) {
    if (error instanceof Error && /DWG could not be opened/.test(error.message)) throw error;
    throw new Error("This DWG could not be opened. Export it as DXF or PDF, then import that.");
  }
}
