// Prints figures onto the official HMRC 2025-26 PDFs and builds the
// capital gains computation sheet. Runs on the server and in the browser. Coordinates come from server/forms/pdfmap.json,
// which was extracted from the published forms (version HMRC 12/25).
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { AppState, TaxYear } from "./model";
import { buildReturn, type BoxEntry } from "./boxes";
import { fmtQty } from "./cgt";
import { RATES } from "./tax";

type Field =
  | { page: number; type: "money" | "digits"; cells: number[]; y: number; align?: "left" }
  | { page: number; type: "text"; x: number; y: number; size?: number; maxWidth?: number; lineHeight?: number };
export interface FormMap { file: string; fields: Record<string, Field>; }

export interface FormSource {
  map: Record<string, FormMap>;
  /** Returns the bytes of one blank HMRC form, by file name. */
  load(file: string): Promise<Uint8Array | ArrayBuffer>;
}
let SRC: FormSource | null = null;
/** Says where the blank HMRC forms live: the disk on a server, or the web folder in a browser. */
export function setFormSource(src: FormSource) { SRC = src; }
const forms = (): FormSource => { if (!SRC) throw new Error("The HMRC forms have not been loaded."); return SRC; };
const INK = rgb(0.05, 0.1, 0.35);

// Standard PDF fonts only cover WinAnsi, so strip anything else.
const safe = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA3\xB7]/g, "");

function drawCells(page: PDFPage, font: PDFFont, f: Extract<Field, { cells: number[] }>, chars: string) {
  const cs = chars.slice(0, f.cells.length).split("");
  const offset = f.align === "left" ? 0 : f.cells.length - cs.length;
  cs.forEach((ch, i) => {
    const w = font.widthOfTextAtSize(ch, 11);
    page.drawText(ch, { x: f.cells[offset + i] - w / 2, y: f.y, size: 11, font, color: INK });
  });
}

function drawField(doc: PDFDocument, font: PDFFont, f: Field | undefined, e: BoxEntry) {
  if (!f || e.value === null) return;
  const page = doc.getPage(f.page);
  if (f.type === "text") {
    const size = f.size ?? 10;
    const text = safe(String(e.value));
    if (f.maxWidth) {
      const words = text.split(/\s+/);
      let line = ""; let y = f.y;
      for (const w of words) {
        const t = line ? line + " " + w : w;
        if (font.widthOfTextAtSize(t, size) > f.maxWidth && line) {
          page.drawText(line, { x: f.x, y, size, font, color: INK }); y -= f.lineHeight ?? size + 2; line = w;
        } else line = t;
      }
      if (line) page.drawText(line, { x: f.x, y, size, font, color: INK });
    } else page.drawText(text, { x: f.x, y: f.y, size, font, color: INK });
    return;
  }
  if (e.kind === "x") return drawCells(page, font, f, "X");
  if (e.kind === "money" || e.kind === "count") return drawCells(page, font, f, String(Math.round(Number(e.value))));
  drawCells(page, font, f, safe(String(e.value)).replace(/[^0-9A-Za-z]/g, "").toUpperCase());
}

async function loadForm(name: string) {
  return PDFDocument.load(await forms().load(forms().map[name].file));
}

export async function buildSa100(state: AppState, year: TaxYear): Promise<PDFDocument> {
  const ret = buildReturn(state, year);
  const src = await loadForm("SA100");
  const font = await src.embedFont(StandardFonts.Helvetica);
  const fields = forms().map.SA100.fields;
  for (const e of ret.entries) {
    if (e.form !== "SA100" || !e.pdfKey) continue;
    drawField(src, font, fields[e.pdfKey], e);
  }
  // Extra marks that are not single entries in the box list.
  const y = state.years[year];
  const mark = (key: string, chars: string) => {
    const f = fields[key];
    if (f && f.type !== "text") drawCells(src.getPage(f.page), font, f, chars);
  };
  if (y.employments.length > 0) mark("TR2.Q1.extra", String(y.employments.length));
  if (ret.needsCgPages) mark("TR2.Q7.extra", "X");
  if (state.profile.name) {
    const f = fields["TR1.name"] as any;
    src.getPage(f.page).drawText(safe(state.profile.name), { x: f.x, y: f.y, size: f.size, font, color: INK });
  }
  try { src.getForm().flatten(); } catch { /* form fields are optional */ }
  // Drop the information sheet and the blank page so the file starts at TR 1.
  src.removePage(1);
  src.removePage(0);
  return src;
}

export async function buildSa102(state: AppState, year: TaxYear): Promise<PDFDocument | null> {
  const ret = buildReturn(state, year);
  const y = state.years[year];
  if (y.employments.length === 0) return null;
  const out = await PDFDocument.create();
  const font = await out.embedFont(StandardFonts.Helvetica);
  const fields = forms().map.SA102.fields;
  for (let i = 0; i < y.employments.length; i++) {
    const src = await loadForm("SA102");
    const [pg] = await out.copyPages(src, [0]);
    out.addPage(pg);
    const tmp = { getPage: () => pg } as unknown as PDFDocument;
    for (const e of ret.entries) {
      if (e.form !== "SA102" || !e.pdfKey || !e.pdfKey.endsWith(`@${i}`)) continue;
      const key = e.pdfKey.split("@")[0];
      if (key === "E1.4" && e.value) {
        const [a, b = ""] = String(e.value).split("/");
        drawField(tmp, font, fields["E1.4"], { ...e, value: a });
        drawField(tmp, font, fields["E1.4b"], { ...e, value: b });
      } else drawField(tmp, font, fields[key], e);
    }
    const name = fields["E1.name"] as any;
    if (state.profile.name) pg.drawText(safe(state.profile.name), { x: name.x, y: name.y, size: name.size, font, color: INK });
    if (state.profile.utr) drawCells(pg, font, fields["E1.utr"] as any, state.profile.utr.replace(/\D/g, ""));
  }
  return out;
}

export async function buildSa108(state: AppState, year: TaxYear): Promise<PDFDocument | null> {
  const ret = buildReturn(state, year);
  if (!ret.needsCgPages) return null;
  const src = await loadForm("SA108");
  const font = await src.embedFont(StandardFonts.Helvetica);
  for (const e of ret.entries) {
    if (e.form !== "SA108" || !e.pdfKey) continue;
    drawField(src, font, forms().map.SA108.fields[e.pdfKey], e);
  }
  return src;
}

const money = (n: number) => (n < 0 ? "-" : "") + "£" + Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function buildComputations(state: AppState, year: TaxYear): Promise<PDFDocument | null> {
  const ret = buildReturn(state, year);
  if (ret.gains.count === 0) return null;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 841.89, H = 595.28, M = 40;
  let page = doc.addPage([W, H]);
  let yy = H - M;
  const black = rgb(0.1, 0.1, 0.1), grey = rgb(0.4, 0.4, 0.4);
  const text = (s: string, x: number, size = 9, f = font, color = black, right = false) => {
    const t = safe(s);
    page.drawText(t, { x: right ? x - f.widthOfTextAtSize(t, size) : x, y: yy, size, font: f, color });
  };
  const cols = [M, 100, 190, 250, 335, 420, 505];
  const header = () => {
    ["Date sold", "Asset", "Quantity", "Proceeds", "Allowable cost", "Gain / loss"].forEach((h, i) => text(h, i < 2 ? cols[i] : cols[i + 1] - 10, 8.5, bold, black, i >= 2));
    text("How the cost was identified", cols[6] + 10, 8.5, bold);
    yy -= 5; page.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: 0.6, color: grey }); yy -= 13;
  };
  const need = (h: number) => { if (yy - h < M) { page = doc.addPage([W, H]); yy = H - M; header(); } };

  text(`Capital gains computations ${year}`, M, 15, bold); yy -= 16;
  text(`Tax year ${RATES[year].label}  ·  ${state.profile.name || "Name: ________________"}  ·  UTR ${state.profile.utr || "__________"}`, M, 9, font, grey); yy -= 12;
  text("Shares are identified in HMRC order: same-day acquisitions, then acquisitions in the following 30 days, then the Section 104 pool. Foreign amounts are converted to sterling at the rate entered for each trade.", M, 8, font, grey); yy -= 22;

  const titles: Record<string, string> = { listed: "Listed shares and securities (SA108 boxes 23 to 27)", unlisted: "Unlisted shares and securities (SA108 boxes 31 to 35)", crypto: "Cryptoassets (SA108 boxes 13.1 to 13.5)", other: "Other property, assets and gains (SA108 boxes 14 to 19)" };
  for (const cat of ["listed", "unlisted", "crypto", "other"] as const) {
    const ds = ret.gains.disposals.filter((d) => d.category === cat);
    if (!ds.length) continue;
    need(60);
    text(titles[cat], M, 11, bold); yy -= 18; header();
    for (const d of ds) {
      need(14 + d.parts.length * 11);
      text(d.date.split("-").reverse().join("/"), cols[0]); text(d.asset, cols[1]);
      text(fmtQty(d.quantity), cols[3] - 10, 9, font, black, true);
      text(money(d.proceeds), cols[4] - 10, 9, font, black, true);
      text(money(d.cost), cols[5] - 10, 9, font, black, true);
      text(money(d.gain), cols[6] - 10, 9, bold, black, true);
      d.parts.forEach((p, i) => {
        const what = p.rule === "same-day" ? "same-day purchase" : p.rule === "30-day" ? `purchase on ${p.buyDate!.split("-").reverse().join("/")} (30-day rule)` : p.rule === "pool" ? "Section 104 pool" : "NO MATCHING PURCHASE";
        text(`${fmtQty(p.quantity)} from ${what}, cost ${money(p.cost)}`, cols[6] + 10, 8, font, grey);
        if (i < d.parts.length - 1) yy -= 11;
      });
      yy -= 15;
    }
    const c = ret.gains.byCategory[cat];
    page.drawLine({ start: { x: M, y: yy + 9 }, end: { x: W - M, y: yy + 9 }, thickness: 0.4, color: grey });
    text(`Total: ${c.count} disposal${c.count === 1 ? "" : "s"}`, cols[0], 9, bold);
    text(money(c.proceeds), cols[4] - 10, 9, bold, black, true); text(money(c.cost), cols[5] - 10, 9, bold, black, true);
    text(`Gains ${money(c.gains)}  ·  Losses ${money(c.losses)}`, cols[6] + 10, 9, bold);
    yy -= 26;
  }
  need(110);
  const t = ret.tax;
  text("Summary", M, 11, bold); yy -= 16;
  const rows: [string, string][] = [
    ["Total gains in the year", money(t.cgGains)], ["Less losses in the year", money(-t.cgLosses)],
    ["Less losses brought forward and used", money(-t.cgLossesBfUsed)], ["Less annual exempt amount", money(-t.cgAeaUsed)],
    ["Taxable gains", money(t.cgTaxable)], ["Losses carried forward", money(t.cgLossesCarriedForward)],
  ];
  for (const [a, b] of rows) { text(a, M); text(b, 330, 9, a === "Taxable gains" ? bold : font, black, true); yy -= 13; }
  return doc;
}

export async function buildAll(state: AppState, year: TaxYear): Promise<PDFDocument> {
  const out = await PDFDocument.create();
  for (const d of [await buildSa100(state, year), await buildSa102(state, year), await buildSa108(state, year), await buildComputations(state, year)]) {
    if (!d) continue;
    const bytes = await d.save();
    const again = await PDFDocument.load(bytes);
    const pages = await out.copyPages(again, again.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  return out;
}
