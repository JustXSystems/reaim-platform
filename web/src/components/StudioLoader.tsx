"use client";

import dynamic from "next/dynamic";

/**
 * The studio opens on a blank floor in the browser. Drawing that on the server as well would hold up the page,
 * and everyone else's, for work the browser has to repeat anyway.
 */
export const StudioLoader = dynamic(() => import("@/studio/ViditStudio").then((module) => module.ViditStudio), {
  ssr: false,
  loading: () => (
    <div role="status" className="grid min-h-60 flex-1 place-content-center gap-3 text-center">
      <span aria-hidden="true" className="mx-auto size-7 rounded-full border-2 border-white/15 border-t-amber motion-safe:animate-spin" />
      <span className="text-sm text-platinum/70">Opening Layout Studio</span>
    </div>
  ),
});
