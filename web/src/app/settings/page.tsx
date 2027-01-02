import { AppHeader } from "@/components/AppHeader";
import { ViditSettingsRoute } from "@/studio/ViditSettingsRoute";
import "@/studio/viditApp.css";

export const metadata = { title: "Settings · ViDiT" };

export default function SettingsPage() {
  return (
    <>
      <AppHeader current="settings" />
      <ViditSettingsRoute />
    </>
  );
}
