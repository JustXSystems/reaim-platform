"use client";

import Link from "next/link";
import { useViditFeatures } from "@/studio/ViditFeature";
import { featureOn, featureShown } from "@/studio/viditFeatures";

export function AppHeader({
  current,
  projectId,
}: {
  current: "projects" | "studio" | "knowledge" | "settings";
  projectId?: string;
}) {
  const features = useViditFeatures();
  const studioHref = projectId ? `/studio/${projectId}` : "/";
  const settingsHref = `/settings?return=${encodeURIComponent(studioHref)}`;
  const links = [
    { id: "header.projects" as const, href: "/", label: "Projects", key: "projects" as const, show: featureShown(features, "header.projects") },
    { id: "header.studio" as const, href: studioHref, label: "Studio", key: "studio" as const, show: featureShown(features, "header.studio") },
    { id: "header.knowledge" as const, href: "/settings?tab=knowledge", label: "Knowledge", key: "knowledge" as const, show: featureShown(features, "header.knowledge") },
    { id: "header.settings" as const, href: settingsHref, label: "Settings", key: "settings" as const, show: true },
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
          {links.filter((item) => item.show).map((item) => {
            const enabled = featureOn(features, item.id);
            const className = `rounded-md px-3 py-2 ${current === item.key ? "bg-amber text-midnight" : "text-platinum/80 hover:bg-white/5"}`;
            if (!enabled) {
              return (
                <span key={item.id} className={`${className} opacity-40`} aria-disabled="true">
                  {item.label}
                </span>
              );
            }
            return (
              <Link key={item.id} href={item.href} className={className}>
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
