import { AppHeader } from "@/components/AppHeader";

export default function StudioPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader current="studio" />
      <iframe
        title="ReAIM AI design studio prototype"
        src="/studio.html"
        className="min-h-0 w-full flex-1 border-0 bg-midnight"
      />
    </div>
  );
}
