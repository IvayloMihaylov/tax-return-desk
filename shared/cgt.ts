// Capital gains engine using HMRC share identification rules:
// 1) same-day, 2) acquisitions in the following 30 days, 3) Section 104 pool.
import type { Trade, AssetCategory, TaxYear } from "./model";

export interface MatchPart {
  rule: "same-day" | "30-day" | "pool" | "unmatched";
  quantity: number;
  cost: number;
  buyDate?: string;
}
export interface Disposal {
  key: string;
  asset: string;
  category: AssetCategory;
  date: string;
  taxYear: string;
  quantity: number;
  proceeds: number;
  cost: number;
  gain: number;
  parts: MatchPart[];
  warning?: string;
}
export interface Holding {
  asset: string;
  category: AssetCategory;
  quantity: number;
  cost: number;
}
export interface CgtResult {
  disposals: Disposal[];
  holdings: Holding[];
  warnings: string[];
}

export const toGbp = (amount: number, fxRate: number) =>
  fxRate && fxRate > 0 ? amount / fxRate : amount;

/** UK tax year label for a date, e.g. 2025-07-01 -> "2025-26". */
export function taxYearOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const start = m > 4 || (m === 4 && d >= 6) ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export function taxYearBounds(year: TaxYear): { start: string; end: string } {
  const s = Number(year.slice(0, 4));
  return { start: `${s}-04-06`, end: `${s + 1}-04-05` };
}

const dayDiff = (a: string, b: string) =>
  Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

const EPS = 1e-9;

interface Day {
  date: string;
  buyQty: number;
  buyCost: number;
  buyRem: number;
  sellQty: number;
  sellProceeds: number;
  sellRem: number;
  pooled: boolean;
}

export function computeCgt(trades: Trade[]): CgtResult {
  const groups = new Map<string, Trade[]>();
  for (const t of trades) {
    if (!t.asset || !t.date || !(t.quantity > 0)) continue;
    const k = `${t.category}|${t.asset.trim().toUpperCase()}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(t);
  }
  const disposals: Disposal[] = [];
  const holdings: Holding[] = [];
  const warnings: string[] = [];

  for (const [k, list] of Array.from(groups.entries())) {
    const [category, asset] = k.split("|") as [AssetCategory, string];
    const byDay = new Map<string, Day>();
    for (const t of list) {
      if (!byDay.has(t.date))
        byDay.set(t.date, { date: t.date, buyQty: 0, buyCost: 0, buyRem: 0, sellQty: 0, sellProceeds: 0, sellRem: 0, pooled: false });
      const d = byDay.get(t.date)!;
      const gross = toGbp(t.quantity * t.price, t.fxRate);
      const fees = toGbp(t.fees || 0, t.fxRate);
      if (t.side === "buy") {
        d.buyQty += t.quantity;
        d.buyCost += gross + fees;
      } else {
        d.sellQty += t.quantity;
        d.sellProceeds += gross - fees;
      }
    }
    const days = Array.from(byDay.values()).sort((a, b) => a.date.localeCompare(b.date));
    const partsByDay = new Map<string, MatchPart[]>();
    // Rule 1: same-day matching takes priority over everything else.
    for (const d of days) {
      d.buyRem = d.buyQty;
      d.sellRem = d.sellQty;
      partsByDay.set(d.date, []);
      const q = Math.min(d.buyQty, d.sellQty);
      if (q > EPS) {
        partsByDay.get(d.date)!.push({ rule: "same-day", quantity: q, cost: (d.buyCost / d.buyQty) * q, buyDate: d.date });
        d.buyRem -= q;
        d.sellRem -= q;
      }
    }
    let poolQty = 0;
    let poolCost = 0;
    for (let i = 0; i < days.length; i++) {
      const d = days[i];
      // Everything bought before today and still unmatched joins the pool.
      for (let j = 0; j < i; j++) {
        const p = days[j];
        if (!p.pooled) {
          if (p.buyRem > EPS) {
            poolQty += p.buyRem;
            poolCost += (p.buyCost / p.buyQty) * p.buyRem;
          }
          p.pooled = true;
        }
      }
      if (d.sellQty <= EPS) continue;
      const parts = partsByDay.get(d.date)!;
      // Rule 2: acquisitions in the 30 days after the disposal, earliest first.
      for (let j = i + 1; j < days.length && d.sellRem > EPS; j++) {
        const f = days[j];
        if (dayDiff(d.date, f.date) > 30) break;
        if (f.buyRem <= EPS) continue;
        const q = Math.min(f.buyRem, d.sellRem);
        parts.push({ rule: "30-day", quantity: q, cost: (f.buyCost / f.buyQty) * q, buyDate: f.date });
        f.buyRem -= q;
        d.sellRem -= q;
      }
      // Rule 3: Section 104 pool at average cost.
      if (d.sellRem > EPS && poolQty > EPS) {
        const q = Math.min(poolQty, d.sellRem);
        const cost = (poolCost / poolQty) * q;
        parts.push({ rule: "pool", quantity: q, cost });
        poolQty -= q;
        poolCost -= cost;
        d.sellRem -= q;
        if (poolQty <= EPS) { poolQty = 0; poolCost = 0; }
      }
      let warning: string | undefined;
      if (d.sellRem > 1e-6) {
        warning = `Sold ${fmtQty(d.sellRem)} more ${asset} than the ledger shows you held. Add the missing purchase.`;
        parts.push({ rule: "unmatched", quantity: d.sellRem, cost: 0 });
        warnings.push(`${d.date}: ${warning}`);
        d.sellRem = 0;
      }
      const cost = parts.reduce((s, p) => s + p.cost, 0);
      disposals.push({
        key: `${k}|${d.date}`, asset, category, date: d.date, taxYear: taxYearOf(d.date),
        quantity: d.sellQty, proceeds: d.sellProceeds, cost, gain: d.sellProceeds - cost, parts, warning,
      });
    }
    for (const p of days) {
      if (!p.pooled && p.buyRem > EPS) {
        poolQty += p.buyRem;
        poolCost += (p.buyCost / p.buyQty) * p.buyRem;
      }
    }
    if (poolQty > 1e-6) holdings.push({ asset, category, quantity: poolQty, cost: poolCost });
  }
  disposals.sort((a, b) => a.date.localeCompare(b.date) || a.asset.localeCompare(b.asset));
  holdings.sort((a, b) => a.asset.localeCompare(b.asset));
  return { disposals, holdings, warnings };
}

export function fmtQty(n: number): string {
  return Number(n.toFixed(6)).toLocaleString("en-GB", { maximumFractionDigits: 6 });
}

export interface CategorySummary {
  count: number;
  proceeds: number;
  cost: number;
  gains: number;
  losses: number;
}
export interface YearGains {
  byCategory: Record<AssetCategory, CategorySummary>;
  count: number;
  proceeds: number;
  cost: number;
  gains: number;
  losses: number;
  net: number;
  disposals: Disposal[];
}

export function summariseYear(result: CgtResult, year: string): YearGains {
  const blank = (): CategorySummary => ({ count: 0, proceeds: 0, cost: 0, gains: 0, losses: 0 });
  const byCategory: Record<AssetCategory, CategorySummary> = { listed: blank(), unlisted: blank(), crypto: blank(), other: blank() };
  const ds = result.disposals.filter((d) => d.taxYear === year);
  const tot = blank();
  for (const d of ds) {
    for (const c of [byCategory[d.category], tot]) {
      c.count += 1;
      c.proceeds += d.proceeds;
      c.cost += d.cost;
      if (d.gain >= 0) c.gains += d.gain;
      else c.losses += -d.gain;
    }
  }
  return { byCategory, ...tot, net: tot.gains - tot.losses, disposals: ds };
}
