export const PANEL_KEY = "vidit-studio-panel";

export function readPanelOpen() {
  if (typeof window === "undefined") return true;
  try {
    const saved = window.localStorage.getItem(PANEL_KEY);
    if (saved === "shut") return false;
    if (saved === "open") return true;
  } catch {
    return true;
  }
  return window.matchMedia("(max-width: 900px)").matches ? false : true;
}

export function writePanelOpen(open: boolean) {
  if (typeof window === "undefined") return open;
  window.localStorage.setItem(PANEL_KEY, open ? "open" : "shut");
  return open;
}
