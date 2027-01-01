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
    <div className="vidit-app" data-theme="dark">
      <dialog id="intro" open aria-label="ViDiT Layout Studio">
        <div id="splash" role="status">
          <svg className="fmark" width="64" height="64" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#e8a44e" />
            <path d="M8 24V8h16v16h-6M8 17h7M18 8v5" fill="none" stroke="#101722" strokeWidth="2.4" strokeLinecap="square" />
          </svg>
          <div className="in-name">ViDiT</div>
          <div className="in-sub">Layout Studio</div>
        </div>
      </dialog>
    </div>
  ),
});
