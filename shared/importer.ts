// Reads pasted or uploaded trade history. Two layouts are understood:
//  - broker:  Date, Action, Symbol, Description, Quantity, Price, Fees & Comm, Amount (any column order, by header)
//  - simple:  date, asset, buy/sell, quantity, price, fees, currency, fx rate, kind
import { TAX_YEARS, uid, type AssetCategory, type TaxYear, type Trade } from "./model";
import { taxYearOf } from "./cgt";

export type DateOrder = "mdy" | "dmy";
export type RowKind = "trade" | "dividend" | "tax" | "interest" | "skip";

export interface ImportRow {
  line: number; // 1-based line in the pasted text
  kind: RowKind;
  date: string; // YYYY-MM-DD, or "" if unreadable
  action: string;
  symbol: string;
  description: string;
  side?: "buy" | "sell";
  quantity?: number;
  price?: number | null; // null = the file had no price
  fees?: number;
  amount?: number | null; // signed cash amount in `currency`
  currency: string;
  fxGiven?: number;
  category?: AssetCategory;
  reason?: string; // why it is left out, or what is needed
}

export interface ParsedImport {
  format: "broker" | "simple" | "none";
  rows: ImportRow[];
  dateOrder: DateOrder;
  dateOrderSure: boolean;
  currency: string;
  currencyDetected: boolean;
}

const SYMBOLS: Record<string, string> = { $: "USD", "£": "GBP", "€": "EUR" };
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "$1,234.56", "-$12.00", "(12.00)" -> number. Empty or unreadable -> null. */
export function parseMoney(raw: string | undefined): number | null {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s || s === "--" || s === "-") return null;
  const neg = /^\(.*\)$/.test(s) || /^[-−]/.test(s) || /[-−]$/.test(s);
  s = s.replace(/[()£$€,\s−-]/g, "").replace(/[A-Za-z]{3}$/, "");
  if (!s || !/^\d*\.?\d+$|^\d+\.$/.test(s)) return null;
  const n = Number(s);
  if (!isFinite(n)) return null;
  return neg ? -n : n;
}

function splitLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { out.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function dateParts(raw: string): { a: number; b: number; y: number } | null {
  const m = raw.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/);
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return { a: Number(m[1]), b: Number(m[2]), y };
}

const cleanDate = (raw: string) => {
  const s = String(raw || "").trim();
  const asOf = s.match(/as of\s+(.+)$/i);
  return (asOf ? asOf[1] : s).trim();
};

const iso = (y: number, m: number, d: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 1900 && y < 2100
    ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : "";

export function parseDate(raw: string, order: DateOrder): string {
  const s = cleanDate(raw);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  const p = dateParts(s);
  if (p) return order === "mdy" ? iso(p.y, p.a, p.b) : iso(p.y, p.b, p.a);
  m = s.match(/^(\d{1,2})[\s\-]([A-Za-z]{3})[A-Za-z]*[\s\-,]+(\d{4})$/);
  if (m) return iso(Number(m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1]));
  m = s.match(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) return iso(Number(m[3]), MONTHS.indexOf(m[1].toLowerCase()) + 1, Number(m[2]));
  return "";
}

type Col = "date" | "action" | "symbol" | "description" | "quantity" | "price" | "fees" | "amount";
const COL_TESTS: [Col, RegExp][] = [
  ["date", /^(date|tradedate|transactiondate|rundate)/],
  ["action", /^(action|type|transaction|activity)/],
  ["symbol", /^(symbol|ticker)/],
  ["description", /^(description|name|security)/],
  ["quantity", /^(quantity|qty|shares|units)/],
  ["price", /^price/],
  ["fees", /^(fees|fee|comm)/],
  ["amount", /^(amount|netamount|total|value)/],
];
const DEFAULT_ORDER: Col[] = ["date", "action", "symbol", "description", "quantity", "price", "fees", "amount"];
const ACTION_WORD = /^(buy|sell|bought|sold|reinvest|qualified|cash div|non-qualified|special|qual div|nra|foreign tax|stock plan|journal|wire|credit interest|bank interest|margin interest|moneylink|adr|long term|short term|pr yr|service fee|misc|security transfer|stock split|internal transfer)/i;
const SIDE_WORD = /^(b|buy|bought|s|sell|sold)$/i;

function headerMap(cells: string[]): Partial<Record<Col, number>> | null {
  const map: Partial<Record<Col, number>> = {};
  cells.forEach((c, i) => {
    const k = c.toLowerCase().replace(/[^a-z]/g, "");
    for (const [col, re] of COL_TESTS) {
      if (map[col] === undefined && re.test(k)) { map[col] = i; break; }
    }
  });
  return map.date !== undefined && map.action !== undefined ? map : null;
}

type Verdict =
  | { kind: "trade"; side: "buy" | "sell"; award?: "plan" | "transfer" }
  | { kind: "dividend" | "tax" | "interest" }
  | { kind: "skip"; reason: string };

export function classifyAction(action: string, quantity: number | null, amount: number | null): Verdict {
  const a = action.toLowerCase().replace(/\s+/g, " ").trim();
  if (/\b(to open|to close|short|expired|assigned|exercise)\b/.test(a)) return { kind: "skip", reason: "Options and short sales follow different rules. Add these by hand." };
  if (/^(buy|bought|b|purchase)$/.test(a) || /reinvest(ment)? shares/.test(a)) return { kind: "trade", side: "buy" };
  if (/^(sell|sold|s|sale)$/.test(a)) return { kind: "trade", side: "sell" };
  if (/stock plan|share plan|stock award|\brsu\b|\bespp\b|\bvest/.test(a)) return { kind: "trade", side: "buy", award: "plan" };
  if (/journaled shares|security transfer|internal transfer|shares (in|received)|transfer of shares/.test(a)) {
    return quantity !== null && quantity > 0
      ? { kind: "trade", side: "buy", award: "transfer" }
      : { kind: "skip", reason: "Shares moved out of the account. This is not a sale." };
  }
  if (/\btax\b|withh/.test(a)) return { kind: "tax" };
  if (/div|cap(ital)? gain/.test(a)) return { kind: "dividend" };
  if (/interest/.test(a)) {
    return /margin/.test(a) || (amount !== null && amount < 0)
      ? { kind: "skip", reason: "Interest you paid. Not an allowable cost for an investor." }
      : { kind: "interest" };
  }
  if (/split/.test(a)) return { kind: "skip", reason: "Share split. Adjust the quantity of your earlier purchases by hand." };
  if (/fee/.test(a)) return { kind: "skip", reason: "Account or ADR fee. Not an allowable cost." };
  return { kind: "skip", reason: "Cash movement or other entry. Not a purchase, sale or dividend." };
}

export function parseImport(text: string, opts: { dateOrder?: DateOrder | "auto"; currency?: string } = {}): ParsedImport {
  const rawLines = text.split(/\r?\n/);
  const sample = rawLines.filter((l) => l.trim()).slice(0, 8);
  const count = (ch: string) => sample.reduce((s, l) => s + l.split(ch).length - 1, 0);
  const delim = count("\t") > 0 ? "\t" : count(";") > count(",") ? ";" : ",";
  const lines = rawLines.map((l, i) => ({ n: i + 1, cells: l.trim() ? splitLine(l.replace(/\r$/, ""), delim) : [] })).filter((l) => l.cells.length > 0 && l.cells.some((c) => c));

  const empty: ParsedImport = { format: "none", rows: [], dateOrder: "mdy", dateOrderSure: false, currency: opts.currency || "USD", currencyDetected: false };
  if (lines.length === 0) return empty;

  // Find a header row, or fall back to the standard column order.
  let map: Partial<Record<Col, number>> | null = null;
  let start = 0;
  for (let i = 0; i < Math.min(lines.length, 15); i++) {
    const m = headerMap(lines[i].cells);
    if (m) { map = m; start = i + 1; break; }
  }
  let format: "broker" | "simple" = "simple";
  if (map) format = "broker";
  else {
    const first = lines.find((l) => /\d/.test(l.cells[0] || ""));
    if (first && first.cells.length >= 5 && ACTION_WORD.test(first.cells[1] || "") && !SIDE_WORD.test(first.cells[2] || "")) {
      format = "broker";
      map = Object.fromEntries(DEFAULT_ORDER.map((c, i) => [c, i])) as Record<Col, number>;
    }
  }

  // Work out the date order from the dates themselves.
  const dateCol = format === "broker" ? map!.date! : 0;
  let sawDmy = false, sawMdy = false;
  for (const l of lines.slice(start)) {
    const p = dateParts(cleanDate(l.cells[dateCol] || ""));
    if (p) { if (p.a > 12) sawDmy = true; if (p.b > 12) sawMdy = true; }
  }
  const sure = sawDmy !== sawMdy;
  const guess: DateOrder = sure ? (sawDmy ? "dmy" : "mdy") : format === "broker" ? "mdy" : "dmy";
  const order: DateOrder = opts.dateOrder && opts.dateOrder !== "auto" ? opts.dateOrder : guess;

  const rows: ImportRow[] = [];
  const symbolCount: Record<string, number> = {};
  const note = (s: string | undefined) => { const m = String(s || "").match(/[$£€]/); if (m) symbolCount[SYMBOLS[m[0]]] = (symbolCount[SYMBOLS[m[0]]] || 0) + 1; };

  if (format === "simple") {
    for (const l of lines) {
      const c = l.cells;
      if (/^date/i.test(c[0] || "")) continue;
      const [d, asset, side, qty, price, fees, currency, fx, kind] = c;
      const date = parseDate(d || "", order);
      const s = /^(b|buy|bought)$/i.test(side || "") ? "buy" : /^(s|sell|sold)$/i.test(side || "") ? "sell" : null;
      const q = parseMoney(qty), p = parseMoney(price);
      const cat = (["listed", "unlisted", "crypto", "other"].includes((kind || "").toLowerCase()) ? kind.toLowerCase() : "listed") as AssetCategory;
      const cur = (currency || "GBP").toUpperCase().slice(0, 3);
      const base = { line: l.n, date, action: side || "", symbol: (asset || "").toUpperCase(), description: "", currency: cur };
      if (!date || !asset || !s || q === null || !(Math.abs(q) > 0)) {
        rows.push({ ...base, kind: "skip", reason: "Could not read this line. Check the date, buy or sell, and quantity." });
        continue;
      }
      const f = parseMoney(fx);
      rows.push({ ...base, kind: "trade", side: s, quantity: Math.abs(q), price: p !== null && p >= 0 ? p : null, fees: Math.abs(parseMoney(fees) || 0), category: cat, fxGiven: cur === "GBP" ? 1 : f && f > 0 ? f : undefined });
    }
    return { format, rows, dateOrder: order, dateOrderSure: sure, currency: "GBP", currencyDetected: true };
  }

  const col = (cells: string[], c: Col) => (map![c] === undefined ? "" : cells[map![c]!] || "");
  for (const l of lines.slice(start)) {
    const c = l.cells;
    const action = col(c, "action");
    const rawDate = col(c, "date");
    if (!action && !/\d/.test(rawDate)) continue; // totals line or stray text
    const date = parseDate(rawDate, order);
    if (!date) { if (/total/i.test(c.join(" "))) continue; rows.push({ line: l.n, kind: "skip", date: "", action, symbol: col(c, "symbol"), description: col(c, "description"), currency: "", reason: "Could not read the date on this line." }); continue; }
    [col(c, "price"), col(c, "amount"), col(c, "fees")].forEach(note);
    const qty = parseMoney(col(c, "quantity"));
    const price = parseMoney(col(c, "price"));
    const fees = Math.abs(parseMoney(col(c, "fees")) || 0);
    const amount = parseMoney(col(c, "amount"));
    const symbol = col(c, "symbol").toUpperCase();
    const description = col(c, "description");
    const base = { line: l.n, date, action, symbol, description, currency: "" };
    const v = classifyAction(action, qty, amount);
    if (v.kind === "skip") { rows.push({ ...base, kind: "skip", reason: v.reason }); continue; }
    if (v.kind !== "trade") { rows.push({ ...base, kind: v.kind, amount: amount ?? 0, reason: amount === null ? "No amount on this line." : undefined }); continue; }
    if (/\s\d{2}\/\d{2}\/\d{4}\s/.test(symbol)) { rows.push({ ...base, kind: "skip", reason: "Options follow different rules. Add these by hand." }); continue; }
    if (qty === null || !(Math.abs(qty) > 0)) { rows.push({ ...base, kind: "skip", reason: "No quantity on this line." }); continue; }
    const q = Math.abs(qty);
    let p: number | null = price !== null ? Math.abs(price) : null;
    if (p === null && amount !== null && Math.abs(amount) > 0) p = Math.max(0, (Math.abs(amount) + (v.side === "sell" ? fees : -fees)) / q);
    if (p !== null && !(p > 0)) p = null;
    const asset = symbol || description.toUpperCase().slice(0, 24);
    if (!asset) { rows.push({ ...base, kind: "skip", reason: "No symbol or description on this line." }); continue; }
    rows.push({
      ...base, symbol: asset, kind: "trade", side: v.side, quantity: q, price: p, fees, amount, category: "listed",
      reason: p !== null ? undefined : v.award === "plan"
        ? "Shares from an employer plan. Enter the market value per share on the day you got them."
        : v.award === "transfer" ? "Shares moved in. Enter what you paid per share, or leave blank if the purchase is already listed."
        : "No price on this line. Enter the price per share.",
    });
  }
  const detected = Object.entries(symbolCount).sort((a, b) => b[1] - a[1])[0]?.[0];
  const currency = (opts.currency || detected || "USD").toUpperCase();
  for (const r of rows) r.currency = currency;
  return { format, rows, dateOrder: order, dateOrderSure: sure, currency, currencyDetected: !!detected };
}

export type RowStatus = "import" | "needs-price" | "needs-rate" | "duplicate" | "income" | "skipped";
export interface BuiltRow extends ImportRow { status: RowStatus; fx?: number; gbp?: number; priceTyped?: boolean }
export interface YearIncome { dividends: number; tax: number; interest: number; count: number }
export interface BuiltImport {
  rows: BuiltRow[];
  trades: Trade[];
  income: Partial<Record<TaxYear, YearIncome>>;
  counts: Record<RowStatus, number>;
}

const tradeKey = (t: { date: string; asset: string; side: string; quantity: number; price: number }) =>
  `${t.date}|${t.asset}|${t.side}|${Number(t.quantity.toFixed(6))}|${Number(t.price.toFixed(4))}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Turn parsed rows into trades and income totals, given exchange rates and any prices typed in. */
export function buildImport(parsed: ParsedImport, opts: {
  existing: Trade[];
  rate: (currency: string, date: string) => number | null;
  prices?: Record<number, number>;
}): BuiltImport {
  const seen = new Map<string, number>();
  for (const t of opts.existing) { const k = tradeKey(t); seen.set(k, (seen.get(k) || 0) + 1); }
  const rows: BuiltRow[] = [];
  const trades: Trade[] = [];
  const income: Partial<Record<TaxYear, YearIncome>> = {};
  const counts: Record<RowStatus, number> = { import: 0, "needs-price": 0, "needs-rate": 0, duplicate: 0, income: 0, skipped: 0 };
  const push = (r: BuiltRow) => { rows.push(r); counts[r.status]++; };
  const fxFor = (r: ImportRow) => (r.fxGiven && r.fxGiven > 0 ? r.fxGiven : r.currency === "GBP" ? 1 : opts.rate(r.currency, r.date));

  for (const r of parsed.rows) {
    if (r.kind === "skip") { push({ ...r, status: "skipped" }); continue; }
    if (r.kind === "trade") {
      const typed = opts.prices?.[r.line];
      const price = r.price ?? (typed && typed > 0 ? typed : null);
      const priceTyped = r.price == null;
      if (price === null) { push({ ...r, status: "needs-price", priceTyped }); continue; }
      const fx = fxFor(r);
      if (!fx) { push({ ...r, price, priceTyped, status: "needs-rate", reason: "No exchange rate for this date yet." }); continue; }
      const t: Trade = { id: uid(), date: r.date, asset: r.symbol, category: r.category || "listed", side: r.side!, quantity: r.quantity!, price, fees: r.fees || 0, currency: r.currency, fxRate: fx };
      const k = tradeKey(t);
      const have = seen.get(k) || 0;
      if (have > 0) { seen.set(k, have - 1); push({ ...r, price, fx, priceTyped, status: "duplicate", reason: "Already in your trades." }); continue; }
      trades.push(t);
      push({ ...r, price, fx, priceTyped, reason: undefined, gbp: r2((t.quantity * t.price + (t.side === "buy" ? t.fees : -t.fees)) / fx), status: "import" });
      continue;
    }
    // dividend, tax or interest
    const ty = taxYearOf(r.date) as TaxYear;
    if (!TAX_YEARS.includes(ty)) { push({ ...r, status: "skipped", reason: `Income in ${ty}, outside the years this app covers.` }); continue; }
    if (r.amount == null || r.amount === 0) { push({ ...r, status: "skipped", reason: r.reason || "No amount on this line." }); continue; }
    const fx = fxFor(r);
    if (!fx) { push({ ...r, status: "needs-rate", reason: "No exchange rate for this date yet." }); continue; }
    const gbp = r.amount / fx;
    const y = (income[ty] ||= { dividends: 0, tax: 0, interest: 0, count: 0 });
    if (r.kind === "dividend") y.dividends += gbp;
    else if (r.kind === "tax") y.tax -= gbp;
    else y.interest += gbp;
    y.count++;
    push({ ...r, fx, gbp: r2(gbp), status: "income" });
  }
  for (const y of Object.values(income)) { y!.dividends = r2(Math.max(0, y!.dividends)); y!.tax = r2(Math.max(0, y!.tax)); y!.interest = r2(Math.max(0, y!.interest)); }
  return { rows, trades, income, counts };
}

/** Earliest and latest dates that need an exchange rate, per currency. */
export function fxNeeds(parsed: ParsedImport): { currencies: string[]; from: string; to: string } | null {
  const need = parsed.rows.filter((r) => r.kind !== "skip" && r.date && r.currency && r.currency !== "GBP" && !r.fxGiven);
  if (need.length === 0) return null;
  const dates = need.map((r) => r.date).sort();
  return { currencies: Array.from(new Set(need.map((r) => r.currency))).sort(), from: dates[0], to: dates[dates.length - 1] };
}

/** Look a rate up, falling back to the last published day before a weekend or holiday. */
export function rateOn(table: Record<string, Record<string, number>> | undefined, currency: string, date: string): number | null {
  if (!table) return null;
  const d = new Date(date + "T00:00:00Z");
  for (let i = 0; i < 10; i++) {
    const k = d.toISOString().slice(0, 10);
    const v = table[k]?.[currency];
    if (v && v > 0) return v;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return null;
}
