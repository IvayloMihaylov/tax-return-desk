import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertTriangle, LineChart, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { useApp, fmtDate, fmtDateShort } from "@/lib/state";
import { NumField, Row } from "@/components/fields";
import { ImportDialog } from "@/components/import-dialog";
import { uid, type AssetCategory, type Trade } from "@shared/model";
import { fmtQty, taxYearOf, toGbp } from "@shared/cgt";
import { gbp, gbp0 } from "@shared/tax";
import { cn } from "@/lib/utils";

const CATS: Record<AssetCategory, string> = { listed: "Listed shares", unlisted: "Unlisted shares", crypto: "Crypto", other: "Other asset" };
const RULES = { "same-day": "Same day", "30-day": "30-day rule", pool: "Section 104 pool", unmatched: "No purchase found" } as const;

const numStr = (label: string, positive: boolean) =>
  z.string().trim().refine((v) => v !== "" && isFinite(Number(v)), `${label} must be a number`).refine((v) => (positive ? Number(v) > 0 : Number(v) >= 0), positive ? `${label} must be more than 0` : `${label} cannot be negative`);
const schema = z.object({
  side: z.enum(["buy", "sell"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  asset: z.string().trim().min(1, "Give the share or coin a name"),
  category: z.enum(["listed", "unlisted", "crypto", "other"]),
  quantity: numStr("Quantity", true),
  price: numStr("Price", true),
  fees: numStr("Fees", false),
  currency: z.string().trim().length(3, "3 letters, like GBP"),
  fxRate: numStr("Rate", true),
});
type FormValues = z.infer<typeof schema>;

const blank = (): FormValues => ({ side: "buy", date: new Date().toISOString().slice(0, 10), asset: "", category: "listed", quantity: "", price: "", fees: "0", currency: "GBP", fxRate: "1" });
const fromTrade = (t: Trade): FormValues => ({ side: t.side, date: t.date, asset: t.asset, category: t.category, quantity: String(t.quantity), price: String(t.price), fees: String(t.fees), currency: t.currency, fxRate: String(t.fxRate) });

function TradeDialog({ open, onOpenChange, editing }: { open: boolean; onOpenChange: (o: boolean) => void; editing: Trade | null }) {
  const { update } = useApp();
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: blank() });
  useEffect(() => { if (open) form.reset(editing ? fromTrade(editing) : blank()); }, [open, editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const w = form.watch();
  const total = toGbp(Number(w.quantity || 0) * Number(w.price || 0), Number(w.fxRate || 1));
  const submit = (v: FormValues) => {
    const cur = v.currency.toUpperCase();
    const t: Trade = { id: editing?.id ?? uid(), side: v.side, date: v.date, category: v.category, asset: v.asset.toUpperCase(), quantity: Number(v.quantity), price: Number(v.price), fees: Number(v.fees), currency: cur, fxRate: cur === "GBP" ? 1 : Number(v.fxRate) };
    update((d) => {
      const i = d.trades.findIndex((x) => x.id === t.id);
      if (i >= 0) d.trades[i] = t; else d.trades.push(t);
    });
    onOpenChange(false);
    form.reset(blank());
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit trade" : "Add a trade"}</DialogTitle>
          <DialogDescription>Add purchases as well as sales. The purchase price is what sets your gain.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(submit)} className="grid gap-4 sm:grid-cols-2" data-testid="form-trade">
            <FormField control={form.control} name="side" render={({ field }) => (
              <FormItem className="sm:col-span-2">
                <FormLabel>Type</FormLabel>
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Trade type">
                  {(["buy", "sell"] as const).map((s) => (
                    <Button key={s} type="button" role="radio" aria-checked={field.value === s} variant={field.value === s ? "default" : "outline"} className="h-11" onClick={() => field.onChange(s)} data-testid={`button-side-${s}`}>{s === "buy" ? "Bought" : "Sold"}</Button>
                  ))}
                </div>
              </FormItem>
            )} />
            <FormField control={form.control} name="date" render={({ field }) => (
              <FormItem><FormLabel>Date</FormLabel><FormControl><Input type="date" className="h-11 text-base" data-testid="input-trade-date" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="asset" render={({ field }) => (
              <FormItem><FormLabel>Share or coin</FormLabel><FormControl><Input className="h-11 text-base uppercase" placeholder="EBAY" autoComplete="off" data-testid="input-trade-asset" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="category" render={({ field }) => (
              <FormItem className="sm:col-span-2"><FormLabel>Kind of asset</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl><SelectTrigger className="h-11" data-testid="select-trade-category"><SelectValue /></SelectTrigger></FormControl>
                  <SelectContent>{Object.entries(CATS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                </Select>
                <FormDescription>This decides which section of the capital gains pages it lands in.</FormDescription>
              </FormItem>
            )} />
            <FormField control={form.control} name="quantity" render={({ field }) => (
              <FormItem><FormLabel>Quantity</FormLabel><FormControl><Input inputMode="decimal" className="tnum h-11 text-base" data-testid="input-trade-quantity" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="price" render={({ field }) => (
              <FormItem><FormLabel>Price each</FormLabel><FormControl><Input inputMode="decimal" className="tnum h-11 text-base" data-testid="input-trade-price" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="fees" render={({ field }) => (
              <FormItem><FormLabel>Fees and stamp duty</FormLabel><FormControl><Input inputMode="decimal" className="tnum h-11 text-base" data-testid="input-trade-fees" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="currency" render={({ field }) => (
              <FormItem><FormLabel>Currency</FormLabel><FormControl><Input className="h-11 text-base uppercase" maxLength={3} data-testid="input-trade-currency" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            {String(w.currency || "").toUpperCase() !== "GBP" && (
              <FormField control={form.control} name="fxRate" render={({ field }) => (
                <FormItem className="sm:col-span-2"><FormLabel>Exchange rate on that day</FormLabel><FormControl><Input inputMode="decimal" className="tnum h-11 text-base" data-testid="input-trade-fx" {...field} /></FormControl>
                  <FormDescription>How many {String(w.currency).toUpperCase()} one pound bought. For example 1.27 for dollars.</FormDescription><FormMessage /></FormItem>
              )} />
            )}
            <p className="text-sm text-muted-foreground sm:col-span-2">Value in pounds: <strong className="tnum text-foreground">{gbp(total || 0)}</strong></p>
            <DialogFooter className="gap-2 sm:col-span-2">
              <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" className="h-11" data-testid="button-save-trade">{editing ? "Save changes" : "Add trade"}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

export default function Trades() {
  const { state, update, year, gains, tax, cgt, yearData, updateYear, ret } = useApp();
  const [dialog, setDialog] = useState(false);
  const [editing, setEditing] = useState<Trade | null>(null);
  const [importing, setImporting] = useState(false);
  const sorted = useMemo(() => [...state.trades].sort((a, b) => b.date.localeCompare(a.date)), [state.trades]);
  const openNew = () => { setEditing(null); setDialog(true); };

  if (state.trades.length === 0) {
    return (
      <>
        <Card>
          <CardContent className="flex flex-col items-start gap-4 p-6 sm:p-8">
            <LineChart className="h-10 w-10 text-muted-foreground" aria-hidden />
            <h1 className="text-xl font-semibold">Add your first trade</h1>
            <p className="max-w-xl text-base text-muted-foreground">Enter every purchase and sale of shares or crypto held outside an ISA or pension. The app matches each sale to the right purchase using HMRC’s rules and works out the gain.</p>
            <div className="flex flex-wrap gap-3">
              <Button className="h-11" onClick={openNew} data-testid="button-add-trade"><Plus className="h-4 w-4" /> Add a trade</Button>
              <Button variant="outline" className="h-11" onClick={() => setImporting(true)} data-testid="button-import"><Upload className="h-4 w-4" /> Import from your broker</Button>
            </div>
          </CardContent>
        </Card>
        <TradeDialog open={dialog} onOpenChange={setDialog} editing={editing} />
        <ImportDialog open={importing} onOpenChange={setImporting} />
      </>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-xl font-semibold">Trades</h1>
        <Button variant="outline" className="h-11" onClick={() => setImporting(true)} data-testid="button-import"><Upload className="h-4 w-4" /> Import trades</Button>
        <Button className="h-11" onClick={openNew} data-testid="button-add-trade"><Plus className="h-4 w-4" /> Add a trade</Button>
      </div>

      {cgt.warnings.length > 0 && (
        <div role="alert" className="flex gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-4 text-sm" data-testid="alert-warnings">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div className="space-y-1">{cgt.warnings.map((w) => <p key={w}>{w}</p>)}</div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card className="min-w-0">
          <CardContent className="p-0">
            <Tabs defaultValue="disposals">
              <div className="border-b px-4 pt-3 sm:px-6">
                <TabsList className="h-11">
                  <TabsTrigger value="disposals" className="h-9" data-testid="tab-disposals">Sales in {year}</TabsTrigger>
                  <TabsTrigger value="ledger" className="h-9" data-testid="tab-ledger">All trades</TabsTrigger>
                  <TabsTrigger value="holdings" className="h-9" data-testid="tab-holdings">Holdings</TabsTrigger>
                </TabsList>
              </div>
              <TabsContent value="disposals" className="m-0">
                {gains.disposals.length === 0 ? (
                  <p className="p-6 text-sm text-muted-foreground">No sales fall in {year}. Switch tax year at the top, or add a sale.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm sm:min-w-[42rem]" data-testid="table-disposals">
                      <thead><tr className="border-b text-left text-muted-foreground"><th className="px-4 py-3 font-medium sm:pl-6">Sold</th><th className="px-3 py-3 font-medium">Asset</th><th className="hidden px-3 py-3 text-right font-medium sm:table-cell">Quantity</th><th className="hidden px-3 py-3 text-right font-medium sm:table-cell">Proceeds</th><th className="hidden px-3 py-3 text-right font-medium sm:table-cell">Cost</th><th className="px-4 py-3 text-right font-medium sm:pr-6">Gain or loss</th></tr></thead>
                      <tbody>
                        {gains.disposals.map((d) => (
                          <tr key={d.key} className="border-b align-top last:border-0" data-testid={`row-disposal-${d.asset}-${d.date}`}>
                            <td className="whitespace-nowrap px-4 py-3 sm:pl-6"><span className="sm:hidden">{fmtDateShort(d.date)}</span><span className="hidden sm:inline">{fmtDate(d.date)}</span></td>
                            <td className="px-3 py-3">
                              <div className="font-medium">{d.asset}</div>
                              <div className="tnum mt-0.5 text-xs text-muted-foreground sm:hidden">Sold for {gbp0(d.proceeds)} · cost {gbp0(d.cost)}</div>
                              <div className="mt-1 flex flex-wrap gap-1">
                                {d.parts.map((p, i) => (
                                  <Badge key={i} variant={p.rule === "unmatched" ? "destructive" : "secondary"} className="font-normal">{fmtQty(p.quantity)} · {RULES[p.rule]}{p.rule === "30-day" && p.buyDate ? ` (${fmtDate(p.buyDate)})` : ""}</Badge>
                                ))}
                              </div>
                            </td>
                            <td className="tnum hidden px-3 py-3 text-right sm:table-cell">{fmtQty(d.quantity)}</td>
                            <td className="tnum hidden px-3 py-3 text-right sm:table-cell">{gbp(d.proceeds)}</td>
                            <td className="tnum hidden px-3 py-3 text-right sm:table-cell">{gbp(d.cost)}</td>
                            <td className={cn("tnum px-4 py-3 text-right font-semibold sm:pr-6", d.gain < 0 && "text-destructive")}>{gbp(d.gain)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </TabsContent>
              <TabsContent value="ledger" className="m-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm sm:min-w-[42rem]" data-testid="table-trades">
                    <thead><tr className="border-b text-left text-muted-foreground"><th className="px-4 py-3 font-medium sm:pl-6">Date</th><th className="px-3 py-3 font-medium">Trade</th><th className="hidden px-3 py-3 text-right font-medium sm:table-cell">Quantity</th><th className="hidden px-3 py-3 text-right font-medium sm:table-cell">Price</th><th className="hidden px-3 py-3 text-right font-medium sm:table-cell">Value in £</th><th className="hidden px-3 py-3 font-medium sm:table-cell">Tax year</th><th className="px-4 py-3 sm:pr-6"><span className="sr-only">Actions</span></th></tr></thead>
                    <tbody>
                      {sorted.map((t) => (
                        <tr key={t.id} className="border-b last:border-0" data-testid={`row-trade-${t.id}`}>
                          <td className="whitespace-nowrap px-4 py-2 sm:pl-6"><span className="sm:hidden">{fmtDateShort(t.date)}</span><span className="hidden sm:inline">{fmtDate(t.date)}</span></td>
                          <td className="px-3 py-2"><span className={cn("mr-2 inline-block w-9 text-xs font-semibold uppercase", t.side === "sell" ? "text-chart-2" : "text-primary")}>{t.side === "buy" ? "Buy" : "Sell"}</span><span className="font-medium">{t.asset}</span> <span className="hidden text-muted-foreground sm:inline">· {CATS[t.category]}</span>
                            <div className="tnum text-xs text-muted-foreground sm:hidden">{fmtQty(t.quantity)} at {t.price.toLocaleString("en-GB", { maximumFractionDigits: 4 })} {t.currency} · {gbp0(toGbp(t.quantity * t.price + (t.side === "buy" ? t.fees : -t.fees), t.fxRate))}</div></td>
                          <td className="tnum hidden px-3 py-2 text-right sm:table-cell">{fmtQty(t.quantity)}</td>
                          <td className="tnum hidden whitespace-nowrap px-3 py-2 text-right sm:table-cell">{t.price.toLocaleString("en-GB", { maximumFractionDigits: 4 })} {t.currency}</td>
                          <td className="tnum hidden px-3 py-2 text-right sm:table-cell">{gbp(toGbp(t.quantity * t.price + (t.side === "buy" ? t.fees : -t.fees), t.fxRate))}</td>
                          <td className="hidden px-3 py-2 text-muted-foreground sm:table-cell">{taxYearOf(t.date)}</td>
                          <td className="whitespace-nowrap px-4 py-1 text-right sm:pr-6">
                            <Button variant="ghost" size="icon" className="h-11 w-11" aria-label={`Edit ${t.asset} trade`} onClick={() => { setEditing(t); setDialog(true); }} data-testid={`button-edit-${t.id}`}><Pencil className="h-4 w-4" /></Button>
                            <Button variant="ghost" size="icon" className="h-11 w-11" aria-label={`Delete ${t.asset} trade`} onClick={() => update((d) => { d.trades = d.trades.filter((x) => x.id !== t.id); })} data-testid={`button-delete-${t.id}`}><Trash2 className="h-4 w-4" /></Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </TabsContent>
              <TabsContent value="holdings" className="m-0">
                {cgt.holdings.length === 0 ? <p className="p-6 text-sm text-muted-foreground">Nothing left in the ledger. Everything bought has been sold.</p> : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm" data-testid="table-holdings">
                      <thead><tr className="border-b text-left text-muted-foreground"><th className="px-4 py-3 font-medium sm:pl-6">Asset</th><th className="px-3 py-3 text-right font-medium">Quantity held</th><th className="px-3 py-3 text-right font-medium">Pooled cost</th><th className="hidden px-4 py-3 text-right font-medium sm:table-cell sm:pr-6">Average cost each</th></tr></thead>
                      <tbody>{cgt.holdings.map((h) => (
                        <tr key={h.category + h.asset} className="border-b last:border-0"><td className="px-4 py-3 font-medium sm:pl-6">{h.asset} <span className="hidden font-normal text-muted-foreground sm:inline">· {CATS[h.category]}</span></td><td className="tnum px-3 py-3 text-right">{fmtQty(h.quantity)}</td><td className="tnum px-3 py-3 text-right">{gbp(h.cost)}</td><td className="tnum hidden px-4 py-3 text-right sm:table-cell sm:pr-6">{gbp(h.cost / h.quantity)}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
                <p className="border-t px-4 py-3 text-sm text-muted-foreground sm:px-6">This is your Section 104 pool: what you still hold and its average cost for future sales.</p>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Capital gains for {year}</CardTitle></CardHeader>
            <CardContent className="divide-y">
              <Row label="Sales" value={gains.count} />
              <Row label="Total proceeds" value={gbp0(gains.proceeds)} />
              <Row label="Gains" value={gbp0(gains.gains)} />
              <Row label="Losses" value={gbp0(-gains.losses)} />
              {tax.cgLossesBfUsed > 0 && <Row label="Earlier losses used" value={gbp0(-tax.cgLossesBfUsed)} />}
              <Row label="Tax-free allowance" value={gbp0(-tax.cgAeaUsed)} />
              <Row label="Taxable gains" value={gbp0(tax.cgTaxable)} />
              <Row strong label="Capital gains tax" value={gbp(tax.cgt)} testId="text-trades-cgt" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-3 p-5">
              <NumField id="lossesBroughtForward" label="Losses from earlier years" value={yearData.lossesBroughtForward} onChange={(v) => updateYear({ lossesBroughtForward: v })} box="SA108 · 45" hint="Unused capital losses you have already reported to HMRC." />
              {tax.cgLossesCarriedForward > 0 && <p className="text-sm text-muted-foreground">Carried forward to next year: <strong className="tnum text-foreground">{gbp0(tax.cgLossesCarriedForward)}</strong></p>}
              <p className="text-sm text-muted-foreground">{ret.needsCgPages ? "You need to fill in the capital gains pages this year." : "You do not need the capital gains pages this year."}</p>
            </CardContent>
          </Card>
        </div>
      </div>
      <TradeDialog open={dialog} onOpenChange={setDialog} editing={editing} />
      <ImportDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
}
