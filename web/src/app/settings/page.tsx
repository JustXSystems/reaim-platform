import { AppHeader } from "@/components/AppHeader";
import { ViditSettingsRoute } from "@/studio/ViditSettingsRoute";
import type { SettingsTab } from "@/studio/ViditSettingsPane";
import "@/studio/viditApp.css";

export const metadata = { title: "Settings · ViDiT" };

function settingsTab(value: string | string[] | undefined): SettingsTab {
  const tab = Array.isArray(value) ? value[0] : value;
  return tab === "rules" || tab === "knowledge" ? tab : "studio";
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const tab = settingsTab((await searchParams).tab);
  return (
    <>
      <AppHeader current="settings" />
      <ViditSettingsRoute initialTab={tab} />
    </>
  );
}
