"use client";

import Link from "next/link";

export function AppHeader({
  current,
  projectId,
}: {
  current: "projects" | "studio" | "knowledge" | "settings";
  projectId?: string;
}) {
  const studioHref = projectId ? `/studio/${projectId}` : "/";
  const settingsHref = `/settings?return=${encodeURIComponent(studioHref)}`;
  const links = [
    { href: studioHref, label: "Studio", key: "studio" as const },
    { href: settingsHref, label: "Settings", key: "settings" as const },
  ];
  return (
    <header className="border-b border-white/10 bg-slate">
      <div className={`mx-auto flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 ${current === "settings" ? "max-w-none" : "max-w-6xl"}`}>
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
          {links.map((item) => {
            const className = `rounded-md px-3 py-2 ${current === item.key || (item.key === "studio" && current === "projects") ? "bg-amber text-midnight" : "text-platinum/80 hover:bg-white/5"}`;
            return (
              <Link key={item.key} href={item.href} className={className}>
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
