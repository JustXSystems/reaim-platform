"use client";

import { sheetSvg } from "./sheet";
import type { LayoutDoc, Look, OptionId } from "./types";

export function SheetView({
  doc,
  look,
  meta,
  option,
}: {
  doc: LayoutDoc;
  look: Look;
  meta: { proj: string; by: string };
  option: OptionId;
}) {
  return <div className="studio-sheet" dangerouslySetInnerHTML={{ __html: sheetSvg(doc, look, meta, option) }} />;
}
