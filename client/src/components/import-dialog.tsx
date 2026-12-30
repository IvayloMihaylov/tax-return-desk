import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FileUp, Loader2 } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useApp, fmtDate } from "@/lib/state";
import { buildImport, fxNeeds, parseImport, rateOn, type BuiltRow, type DateOrder, type RowStatus } from "@shared/importer";
import { TAX_YEARS, type TaxYear } from "@shared/model";
import { fmtQty } from "@shared/cgt";
import { gbp } from "@shared/tax";
import { cn } from "@/lib/utils";

const EXAMPLE = [
  "Date\tAction\tSymbol\tDescription\tQuantity\tPrice\tFees & Comm\tAmount",
  "12/15/2025\tQualified Dividend\tEBAY\tEBAY INC\t\t\t\t$82.00",
  "12/15/2025\tNRA Tax Adj\tEBAY\tEBAY INC\t\t\t\t-$12.30",
  "11/20/2025\tSell\tEBAY\tEBAY INC\t100\t$76.50\t$0.25\t$7,649.75",
  "09/10/2025\tStock Plan Activity\tEBAY\tEBAY INC\t40\t\t\t",
  "08/04/2025\tBuy\tVOO\tVANGUARD S&P 500 ETF\t10\t$570.10\t\t-$5,701.00",
  "07/01/2025\tWire Funds\t\tWIRED FUNDS DISBURSED\t\t\t\t-$10,000.00",
].join("\n");

const STATUS: Record<RowStatus, { label: string; tone: string }> = {
  import: { label: "Will add", tone: "bg-primary/10 text-primary border-primary/30" },
  "needs-price": { label: "Needs a price", tone: "bg-chart-4/15 text-foreground border-chart-4/50" },
  "needs-rate": { label: "Needs a rate", tone: "bg-chart-4/15 text-foreground border-chart-4/50" },
  duplicate: { label: "Already in", tone: "bg-muted text-muted-foreground" },
  income: { label: "Income", tone: "bg-accent text-accent-foreground" },
  skipped: { label: "Left out", tone: "bg-muted text-muted-foreground" },
};

type FxTable = Record<string, Record<string, number>>;

export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { state, update } = useApp();
  const [text, setText] = useState("");
  const [order, setOrder] = useState<DateOrder | "auto">("auto");
  const [currency, setCurrency] = useState("");
  const [fxMode, setFxMode] = useState<"daily" | "single">("daily");
  const [singleRate, setSingleRate] = useState("");
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [incomeOn, setIncomeOn] = useState<Partial<Record<TaxYear, boolean>>>({});
  const [showAll, setShowAll] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (!open) { setText(""); setOrder("auto"); setCurrency(""); setPrices({}); setIncomeOn({}); setShowAll(false); setSingleRate(""); setFxMode("daily"); } }, [open]);

  const parsed = useMemo(() => parseImport(text, { dateOrder: order, currency: currency || undefined }), [text, order, currency]);
  const needs = useMemo(() => fxNeeds(parsed), [parsed]);
  const fxKey = needs ? `/api/fx?currencies=${needs.currencies.join(",")}&from=${needs.from}&to=${needs.to}` : "";
  const fx = useQuery<{ rates: FxTable; source: string }>({
    queryKey: [fxKey],
    queryFn: async () => (await apiRequest("GET", fxKey)).json(),
    enabled: !!needs && fxMode === "daily",
  });
  const single = Number(singleRate);
  const built = useMemo(() => buildImport(parsed, {
    existing: state.trades,
    rate: (cur, date) => (fxMode === "single" ? (single > 0 ? single : null) : rateOn(fx.data?.rates, cur, date)),
    prices: Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, Number(v)])),
  }), [parsed, state.trades, fxMode, single, fx.data, prices]);

  const years = TAX_YEARS.filter((y) => built.income[y] && built.income[y]!.count > 0);
  const isOn = (y: TaxYear) => incomeOn[y] ?? (state.years[y].dividendsForeign === 0 && state.years[y].dividendsForeignTax === 0);
  const c = built.counts;
  const hasText = text.trim().length > 0;
  const usable = parsed.rows.some((r) => r.kind !== "skip");
  const waiting = fxMode === "daily" && !!needs && fx.isFetching;
  const incomeToSet = years.some(isOn);
  const visible = showAll ? built.rows : built.rows.filter((r) => r.status !== "skipped" && r.status !== "duplicate");
  const reasons = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of built.rows) if (r.status === "skipped" || r.status === "duplicate") m.set(r.reason || "Left out", (m.get(r.reason || "Left out") || 0) + 1);
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [built.rows]);

  const confirm = () => {
    update((d) => {
      d.trades.push(...built.trades);
      for (const y of years) {
        if (!isOn(y)) continue;
        const inc = built.income[y]!;
        d.years[y].dividendsForeign = inc.dividends;
        d.years[y].dividendsForeignTax = inc.tax;
        if (inc.interest > 0) d.years[y].interestForeign = inc.interest;
      }
    });
    onOpenChange(false);
  };

  const onFile = (f: File | undefined) => {
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result || ""));
    reader.readAsText(f);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Import trades</DialogTitle>
          <DialogDescription>Paste your broker’s transaction history, or choose the CSV file. The app keeps buys, sells and dividends, and leaves the rest out.</DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <p className="text-sm font-medium">Columns it looks for</p>
          <p className="overflow-x-auto whitespace-nowrap rounded-md border bg-muted px-3 py-2 font-mono text-xs" data-testid="text-import-columns">Date · Action · Symbol · Description · Quantity · Price · Fees &amp; Comm · Amount</p>
          <p className="text-sm text-muted-foreground">Copy the rows with the header line. Any column order works. The older layout (date, asset, buy/sell, quantity, price, fees, currency, fx rate) still works too.</p>
        </div>

        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={hasText ? 5 : 7} wrap="off" className="font-mono text-xs" placeholder={EXAMPLE} data-testid="textarea-import" aria-label="Transactions to import" />
        <div className="flex flex-wrap gap-2">
          <input ref={fileRef} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} data-testid="input-import-file" />
          <Button type="button" variant="outline" className="h-11" onClick={() => fileRef.current?.click()} data-testid="button-choose-file"><FileUp className="h-4 w-4" /> Choose a CSV file</Button>
          {!hasText && <Button type="button" variant="ghost" className="h-11 text-muted-foreground" onClick={() => setText(EXAMPLE)} data-testid="button-import-sample">Try a sample</Button>}
          {hasText && <Button type="button" variant="ghost" className="h-11 text-muted-foreground" onClick={() => { setText(""); setPrices({}); }} data-testid="button-import-clear">Clear</Button>}
        </div>

        {hasText && !usable && (
          <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm" role="alert" data-testid="text-import-unreadable">Could not find any buys, sells or dividends in that. Include the header line that starts with “Date”.</p>
        )}

        {usable && (
          <div className="space-y-4" data-testid="import-preview">
            <div className="rounded-md border bg-muted/40 p-4" aria-live="polite">
              <p className="text-base font-semibold" data-testid="text-import-count">{c.import} trade{c.import === 1 ? "" : "s"} ready to add</p>
              <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground" data-testid="text-import-summary">
                {c["needs-price"] > 0 && <li className="font-medium text-foreground">{c["needs-price"]} need a price</li>}
                {c["needs-rate"] > 0 && <li className="font-medium text-foreground">{c["needs-rate"]} waiting for an exchange rate</li>}
                {c.income > 0 && <li>{c.income} dividend, tax or interest line{c.income === 1 ? "" : "s"}</li>}
                {c.duplicate > 0 && <li>{c.duplicate} already in your trades</li>}
                {c.skipped > 0 && <li>{c.skipped} left out</li>}
              </ul>
            </div>

            {parsed.format === "broker" && (
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="imp-order" className="text-sm font-medium">Date style</Label>
                  <Select value={order === "auto" ? parsed.dateOrder : order} onValueChange={(v) => setOrder(v as DateOrder)}>
                    <SelectTrigger id="imp-order" className="h-11" data-testid="select-date-order"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="mdy">Month first (US)</SelectItem>
                      <SelectItem value="dmy">Day first (UK)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-sm text-muted-foreground">{parsed.dateOrderSure && order === "auto" ? "Worked out from your dates." : "Check the dates below look right."}</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="imp-cur" className="text-sm font-medium">Currency</Label>
                  <Select value={parsed.currency} onValueChange={setCurrency}>
                    <SelectTrigger id="imp-cur" className="h-11" data-testid="select-import-currency"><SelectValue /></SelectTrigger>
                    <SelectContent>{["USD", "GBP", "EUR", "CAD", "CHF", "AUD", "JPY"].map((k) => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectContent>
                  </Select>
                  <p className="text-sm text-muted-foreground">{parsed.currencyDetected && !currency ? "Taken from the money symbols." : "Used for every line."}</p>
                </div>
                {parsed.currency !== "GBP" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="imp-fx" className="text-sm font-medium">Pounds conversion</Label>
                    <Select value={fxMode} onValueChange={(v) => setFxMode(v as "daily" | "single")}>
                      <SelectTrigger id="imp-fx" className="h-11" data-testid="select-fx-mode"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="daily">Rate on each day</SelectItem>
                        <SelectItem value="single">One rate I type in</SelectItem>
                      </SelectContent>
                    </Select>
                    {fxMode === "single" ? (
                      <Input inputMode="decimal" className="tnum h-11 text-base" placeholder={`${parsed.currency} per £1, e.g. 1.30`} value={singleRate} onChange={(e) => setSingleRate(e.target.value.replace(/[^0-9.]/g, ""))} aria-label={`${parsed.currency} per pound`} data-testid="input-single-rate" />
                    ) : (
                      <p className="text-sm text-muted-foreground" data-testid="text-fx-status">
                        {waiting ? <span className="inline-flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Fetching rates</span>
                          : fx.isError ? <span className="text-destructive">Could not fetch rates. Switch to one rate you type in.</span>
                          : fx.data ? fx.data.source + "." : ""}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {visible.length > 0 && (
              <div className="max-h-72 overflow-auto rounded-md border" data-testid="table-import-preview">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-card"><tr className="border-b text-left text-muted-foreground"><th className="px-3 py-2 font-medium">Date</th><th className="px-3 py-2 font-medium">What</th><th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Value in £</th><th className="hidden px-3 py-2 font-medium sm:table-cell">Result</th></tr></thead>
                  <tbody>{visible.map((r) => <PreviewRow key={r.line} r={r} price={prices[r.line] ?? ""} setPrice={(v) => setPrices((p) => ({ ...p, [r.line]: v }))} />)}</tbody>
                </table>
              </div>
            )}

            {(c.skipped > 0 || c.duplicate > 0) && (
              <div className="rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">Why {c.skipped + c.duplicate} line{c.skipped + c.duplicate === 1 ? " is" : "s are"} left out</p>
                  <Button type="button" variant="ghost" className="h-11 text-muted-foreground" onClick={() => setShowAll((s) => !s)} data-testid="button-show-skipped">{showAll ? "Hide them" : "Show them in the list"}</Button>
                </div>
                <ul className="mt-1 space-y-1 text-muted-foreground" data-testid="list-skip-reasons">
                  {reasons.map(([reason, k]) => <li key={reason}><span className="tnum font-medium text-foreground">{k}</span> · {reason}</li>)}
                </ul>
              </div>
            )}

            {years.map((y) => {
              const inc = built.income[y]!;
              const cur = state.years[y];
              return (
                <div key={y} className="flex items-start gap-3 rounded-md border p-3" data-testid={`income-toggle-${y}`}>
                  <Switch id={`inc-${y}`} checked={isOn(y)} onCheckedChange={(v) => setIncomeOn((s) => ({ ...s, [y]: v }))} className="mt-0.5" data-testid={`switch-income-${y}`} />
                  <div className="min-w-0 text-sm">
                    <Label htmlFor={`inc-${y}`} className="text-sm font-medium leading-snug">Set foreign dividends for {y} from this file</Label>
                    <p className="tnum mt-1 text-muted-foreground">Dividends {gbp(inc.dividends)} · foreign tax taken off {gbp(inc.tax)}{inc.interest > 0 ? ` · interest ${gbp(inc.interest)}` : ""}</p>
                    {(cur.dividendsForeign > 0 || cur.dividendsForeignTax > 0) && <p className="tnum mt-1 text-muted-foreground">Replaces what is there now: {gbp(cur.dividendsForeign)} and {gbp(cur.dividendsForeignTax)}.</p>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" className="h-11" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button className="h-11" disabled={waiting || (built.trades.length === 0 && !incomeToSet)} onClick={confirm} data-testid="button-confirm-import">
            {built.trades.length > 0 ? `Add ${built.trades.length} trade${built.trades.length === 1 ? "" : "s"}` : incomeToSet ? "Save dividends" : "Nothing to add"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PreviewRow({ r, price, setPrice }: { r: BuiltRow; price: string; setPrice: (v: string) => void }) {
  const st = STATUS[r.status];
  const typed = !!r.priceTyped;
  const what = r.kind === "trade"
    ? `${r.side === "buy" ? "Buy" : "Sell"} ${fmtQty(r.quantity || 0)} ${r.symbol}${r.price != null ? ` at ${r.price.toLocaleString("en-GB", { maximumFractionDigits: 4 })} ${r.currency}` : ""}`
    : `${r.action}${r.symbol ? ` · ${r.symbol}` : ""}${r.amount != null && r.amount !== 0 ? ` · ${r.amount.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${r.currency}` : ""}`;
  return (
    <tr className="border-b align-top last:border-0" data-testid={`import-row-${r.line}`} data-status={r.status}>
      <td className="whitespace-nowrap px-3 py-2">{r.date ? fmtDate(r.date) : "?"}</td>
      <td className="px-3 py-2">
        <div className={cn(r.status === "skipped" || r.status === "duplicate" ? "text-muted-foreground" : "font-medium")}>{what}</div>
        <Badge variant="outline" className={cn("my-1 whitespace-nowrap font-normal sm:hidden", st.tone)}>{st.label}{r.gbp != null ? ` · ${gbp(Math.abs(r.gbp))}` : ""}</Badge>
        {r.kind === "trade" && r.status !== "skipped" && <div className="text-xs text-muted-foreground">{r.action}{r.fx && r.currency !== "GBP" ? ` · ${r.fx.toFixed(4)} ${r.currency} per £1` : ""}</div>}
        {r.reason && r.status !== "import" && <div className="mt-0.5 text-xs text-muted-foreground">{r.reason}</div>}
        {typed && (
          <div className="mt-1.5 flex items-center gap-2">
            <Input inputMode="decimal" className="tnum h-11 w-36 text-base" placeholder={`Price in ${r.currency}`} value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ""))} aria-label={`Price per share for ${r.symbol} on ${r.date}`} data-testid={`input-import-price-${r.line}`} />
            <span className="text-xs text-muted-foreground">per share</span>
          </div>
        )}
      </td>
      <td className="tnum hidden whitespace-nowrap px-3 py-2 text-right sm:table-cell">{r.gbp != null ? gbp(r.kind === "tax" ? -Math.abs(r.gbp) : r.gbp) : ""}</td>
      <td className="hidden px-3 py-2 sm:table-cell"><Badge variant="outline" className={cn("whitespace-nowrap font-normal", st.tone)}>{st.label}</Badge></td>
    </tr>
  );
}
