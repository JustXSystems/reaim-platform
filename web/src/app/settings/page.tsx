import { Suspense } from "react";
import { AppHeader } from "@/components/AppHeader";
import { StudioSettings } from "@/studio/StudioSettings";

export const metadata = { title: "Settings · ViDiT" };

export default function SettingsPage() {
  return (
    <>
      <AppHeader current="settings" />
      <Suspense fallback={<main className="mx-auto w-full max-w-6xl px-6 py-16 text-platinum/70">Opening settings</main>}>
        <StudioSettings />
      </Suspense>
    </>
  );
}
