import Link from "next/link";

export function AppHeader({
  current,
  projectId,
}: {
  current: "projects" | "studio";
  projectId?: string;
}) {
  const studioHref = projectId ? `/studio/${projectId}` : "/studio";
  return (
    <header className="border-b border-white/10 bg-slate">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
        <Link href="/" className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-amber text-sm font-bold text-midnight">
            R
          </span>
          <span>
            <span className="block text-lg font-semibold tracking-tight">ReAIM AI</span>
            <span className="block text-xs text-platinum/70">Layout Studio</span>
          </span>
        </Link>
        <nav className="flex items-center gap-2 text-sm">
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
        </nav>
      </div>
    </header>
  );
}
