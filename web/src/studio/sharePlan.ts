export function studioShareLink(origin: string, projectId?: string, view?: string) {
  const base = origin.replace(/\/$/, "");
  if (projectId) return `${base}/studio/${encodeURIComponent(projectId)}`;
  return view ? `${base}/studio#${view}` : `${base}/studio`;
}

export function studioShareText(name: string, link: string, hasProject: boolean) {
  return hasProject ? `${name} layout: ${link}` : `${name} layout. Open the project file in Layout Studio: ${link}`;
}

export function studioSharePayload(document: unknown, underlay: unknown) {
  return JSON.stringify({ app: "reaim", format: 1, ...(document as object), under: underlay }, null, 2);
}
