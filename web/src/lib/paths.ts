/** Where the app is mounted, such as `/vidit`. Links add it by themselves; files fetched by hand need `asset`. */
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const asset = (path: string) => `${BASE_PATH}${path}`;

/** The API as the browser sees it. */
export const PUBLIC_API = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

/** The server renders pages next to the API, so it asks it directly instead of going out through the public address. */
export const apiBase = typeof window === "undefined" ? process.env.API_INTERNAL_URL || PUBLIC_API : PUBLIC_API;
