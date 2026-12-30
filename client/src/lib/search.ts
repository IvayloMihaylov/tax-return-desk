import type { BoxEntry } from "@shared/boxes";

/** Plain-language search over return boxes. Understands "box 26", "TR 4", "cg2 gains". */
export function filterBoxes(entries: BoxEntry[], query: string): BoxEntry[] {
  const q = query.toLowerCase().trim().replace(/\b(tr|cg|tc|e|f)\s+(\d)\b/g, "$1$2");
  if (!q) return entries;
  const raw = q.split(/\s+/).filter(Boolean);
  const boxTokens: string[] = [];
  const words: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i];
    if (w === "box" || w === "boxes") continue;
    if (/^\d+(\.\d+)?[a-z]{0,2}$/.test(w)) boxTokens.push(w);
    else words.push(w);
  }
  return entries.filter((e) => {
    const box = e.box.toLowerCase();
    if (!boxTokens.every((t) => box === t || box.startsWith(t + "."))) return false;
    const hay = `${e.form} ${e.formTitle} ${e.page} ${e.page.replace(/\s/g, "")} ${e.label} ${e.section} ${e.keywords || ""} ${e.online || ""} ${e.from}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
