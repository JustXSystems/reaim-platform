"use client";

import dynamic from "next/dynamic";
import "@/studio/viditApp.css";

/**
 * The studio opens on a blank floor in the browser. Drawing that on the server as well would hold up the page,
 * and everyone else's, for work the browser has to repeat anyway.
 */
export const StudioLoader = dynamic(() => import("@/studio/ViditStudio").then((module) => module.ViditStudio), {
  ssr: false,
  loading: () => (
    <div role="status" className="vidit-boot">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#e8a44e" />
        <path d="M8 24V8h16v16h-6M8 17h7M18 8v5" fill="none" stroke="#101722" strokeWidth="2.4" strokeLinecap="square" />
      </svg>
      <b>ViDiT</b>
      <span>Opening Layout Studio</span>
    </div>
  ),
});
