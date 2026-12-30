// One place that knows where the app's server side lives.
//  - "node": the built-in server (hosted preview, Mac app, `node standalone.mjs`). Paths look like /api/state.
//  - "php":  a plain web folder with PHP, such as a NAS. Everything goes through api.php?p=state.
const RAW_BASE = "__PORT_5000__";
export const API_BASE = RAW_BASE.startsWith("__") ? "" : RAW_BASE;
export const BACKEND: "node" | "php" = import.meta.env.VITE_BACKEND === "php" ? "php" : "node";

export function apiUrl(path: string): string {
  if (BACKEND === "node") return `${API_BASE}${path}`;
  const [route, query] = path.replace(/^\/api\//, "").split("?");
  return `api.php?p=${route}${query ? `&${query}` : ""}`;
}
