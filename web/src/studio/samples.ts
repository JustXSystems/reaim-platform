import { asset } from "@/lib/paths";

export type SampleKind = "image" | "pdf" | "dxf" | "dwg";
export type SampleOrigin = "architect" | "cad";
export type SampleScale = "published" | "sheet" | "approximate";

export type FloorSample = {
  id: string;
  name: string;
  file: string;
  kind: SampleKind;
  origin: SampleOrigin;
  widthM: number;
  depthM: number;
  scale: SampleScale;
  topology: string;
  license: string;
  source: string;
};

export type SampleCatalog = {
  version: number;
  samples: FloorSample[];
};

export async function loadSampleCatalog(): Promise<FloorSample[]> {
  const response = await fetch(asset("/samples/catalog.json"));
  if (!response.ok) throw new Error("The sample catalog could not be opened.");
  const catalog = (await response.json()) as SampleCatalog;
  if (!Array.isArray(catalog.samples) || catalog.samples.length < 1) {
    throw new Error("The sample catalog is empty.");
  }
  return catalog.samples;
}

export async function fileFromSample(sample: FloorSample): Promise<File> {
  const response = await fetch(asset(sample.file));
  if (!response.ok) throw new Error(`${sample.name} could not be downloaded.`);
  const blob = await response.blob();
  const name = sample.file.split("/").pop() || `${sample.id}.${sample.kind === "image" ? "png" : sample.kind}`;
  const type =
    sample.kind === "pdf"
      ? "application/pdf"
      : sample.kind === "dxf"
        ? "application/dxf"
        : sample.kind === "dwg"
          ? "application/acad"
          : blob.type || "image/png";
  return new File([blob], name, { type });
}
