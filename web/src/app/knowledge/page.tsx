import { redirect } from "next/navigation";

export const metadata = { title: "Knowledge Base · ViDiT" };

export default function KnowledgePage() {
  redirect("/settings?tab=knowledge");
}
