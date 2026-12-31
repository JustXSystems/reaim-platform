import Link from "next/link";

export function AppHeader({
  current,
  projectId,
}: {
  current: "projects" | "studio" | "knowledge" | "settings";
  projectId?: string;
}) {
  const studioHref = projectId ? `/studio/${projectId}` : "/studio";
  const settingsHref = `/settings?return=${encodeURIComponent(studioHref)}`;
  return (
    <header className="border-b border-white/10 bg-slate">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4">
        <Link href="/" className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-amber text-sm font-bold text-midnight">
            V
          </span>
          <span>
            <span className="block text-lg font-semibold tracking-tight">ViDiT</span>
            <span className="block text-xs text-platinum/70">Layout Studio</span>
          </span>
        </Link>
        <nav className="flex items-center gap-1 text-sm sm:gap-2">
          <Link
            href="/"
            className={`rounded-md px-3 py-2 ${current === "projects" ? "bg-amber text-midnight" : "text-platinum/80 hover:bg-white/5"}`}
          >
            Projects
          </Link>
          <Link
            href={studioHref}
            className={`rounded-md px-3 py-2 ${current === "studio" ? "bg-amber text-midnight" : "text-platinum/80 hover:bg-white/5"}`}
          >
            Studio
          </Link>
          <Link
            href="/knowledge"
            className={`rounded-md px-3 py-2 ${current === "knowledge" ? "bg-amber text-midnight" : "text-platinum/80 hover:bg-white/5"}`}
          >
            Knowledge
          </Link>
          <Link
            href={settingsHref}
            className={`rounded-md px-3 py-2 ${current === "settings" ? "bg-amber text-midnight" : "text-platinum/80 hover:bg-white/5"}`}
          >
            Settings
          </Link>
        </nav>
      </div>
    </header>
  );
}
