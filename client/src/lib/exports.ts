// Downloads. With the built-in server the file comes from the server. In a plain web folder
// (a NAS) the browser builds the spreadsheet and the filled-in HMRC forms itself.
import { apiUrl } from "@/lib/api";
import { normaliseState, TAX_YEARS, type TaxYear } from "@shared/model";

function saveBlob(bytes: BlobPart, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

let formsReady: Promise<typeof import("@shared/pdf")> | null = null;
function pdfTools() {
  if (!formsReady) {
    formsReady = (async () => {
      const pdf = await import("@shared/pdf");
      const map = await (await fetch("forms/pdfmap.json")).json();
      pdf.setFormSource({
        map,
        load: async (file) => {
          const res = await fetch(`forms/${file}`);
          if (!res.ok) throw new Error(`Could not load ${file}`);
          return res.arrayBuffer();
        },
      });
      return pdf;
    })().catch((err) => { formsReady = null; throw err; });
  }
  return formsReady;
}

/** Handles the same paths the server does: /api/export/backup, /api/export/csv and /api/export/pdf. */
export async function exportInBrowser(path: string): Promise<void> {
  const url = new URL(path, "http://x");
  const kind = url.pathname.replace("/api/export/", "");
  if (kind === "backup") {
    const a = document.createElement("a"); // the server sends this one as a file
    a.href = apiUrl(path); a.download = "tax-return-backup.json";
    document.body.appendChild(a); a.click(); a.remove();
    return;
  }
  const year = url.searchParams.get("year") as TaxYear;
  if (!TAX_YEARS.includes(year)) return;
  const saved = await (await fetch(apiUrl("/api/state"), { cache: "no-store" })).json();
  const state = normaliseState(saved.state);
  if (kind === "csv") {
    const { returnCsv } = await import("@shared/boxes");
    saveBlob(returnCsv(state, year), "text/csv;charset=utf-8", `return-boxes-${year}.csv`);
    return;
  }
  if (kind === "pdf") {
    const doc = url.searchParams.get("doc") || "all";
    const pdf = await pdfTools();
    const builders: Record<string, () => Promise<{ save(): Promise<Uint8Array> } | null>> = {
      sa100: () => pdf.buildSa100(state, year), sa102: () => pdf.buildSa102(state, year),
      sa108: () => pdf.buildSa108(state, year), computations: () => pdf.buildComputations(state, year),
      all: () => pdf.buildAll(state, year),
    };
    const built = builders[doc] ? await builders[doc]() : null;
    if (!built) throw new Error("Nothing to put on that form yet.");
    saveBlob(await built.save(), "application/pdf", `${doc === "all" ? "tax-return" : doc}-${year}.pdf`);
  }
}
