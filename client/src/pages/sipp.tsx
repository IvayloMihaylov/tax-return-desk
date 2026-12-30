import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { Area, AreaChart, CartesianGrid, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ArrowRight, CalendarClock, PiggyBank } from "lucide-react";
import { useApp, fmtDate } from "@/lib/state";
import { Row } from "@/components/fields";
import { planSipp, RATES, gbp, gbp0, type SippPoint } from "@shared/tax";
import { cn } from "@/lib/utils";

type Mode = "zero" | "match" | "custom";

export default function Sipp() {
  const { year, setYear, yearData, gains, yearClosed, update } = useApp();
  const plan = useMemo(() => planSipp(year, yearData, gains), [year, yearData, gains]);
  const R = RATES[year];
  const owes = plan.baseline.balance > 0.5;
  const [mode, setMode] = useState<Mode>("zero");
  const [custom, setCustom] = useState(0);
  useEffect(() => { setCustom(Math.min(plan.maxGross, Math.round((plan.zeroBill?.gross ?? plan.maxGross / 2) / 100) * 100)); }, [plan.maxGross, plan.zeroBill?.gross]);
  useEffect(() => { if (!owes) setMode("custom"); }, [owes]);

  const point: SippPoint = mode === "zero" ? plan.zeroBill ?? plan.best : mode === "match" ? plan.reliefCoversBill ?? plan.best : plan.at(custom);
  const reached = mode === "zero" ? !!plan.zeroBill : mode === "match" ? !!plan.reliefCoversBill : true;
  const nextYear = `${Number(year.slice(0, 4)) + 1}-${String(Number(year.slice(0, 4)) + 2).slice(2)}`;
  const rate = point.gross > 0 ? Math.round((point.totalRelief / point.gross) * 100) : 0;

  const modes: { id: Mode; title: string; sub: string; show: boolean }[] = [
    { id: "zero", title: "Clear the bill", sub: "Pay in enough that nothing is left to pay HMRC.", show: owes },
    { id: "match", title: "Relief matches the bill", sub: "Total tax relief equals what you owe. Smaller payment.", show: owes },
    { id: "custom", title: "Pick an amount", sub: "Move the slider and see the effect.", show: true },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">SIPP planner</h1>
        <p className="mt-1 max-w-2xl text-base text-muted-foreground">Paying into a SIPP gives you 20% from HMRC straight into the pension, and can cut your Self Assessment bill on top. This works out how much to pay in.</p>
      </div>

      {yearClosed && (
        <div className="flex flex-col gap-4 rounded-md border bg-muted/60 p-4 sm:flex-row sm:items-center" role="note" data-testid="alert-year-closed">
          <CalendarClock className="hidden h-5 w-5 shrink-0 text-muted-foreground sm:block" />
          <p className="min-w-0 flex-1 text-sm"><strong>The {year} tax year closed on {fmtDate(R.yearEnd)}.</strong> A SIPP payment made now cannot reduce this bill. It counts for {nextYear}. The figures below show what would have happened.</p>
          {year === "2025-26" && <Button className="h-11 shrink-0 self-start sm:self-auto" onClick={() => setYear("2026-27")} data-testid="button-switch-year">Plan {nextYear} instead <ArrowRight className="h-4 w-4" /></Button>}
        </div>
      )}

      {plan.maxGross <= 0 ? (
        <Card><CardContent className="flex flex-col items-start gap-3 p-6 sm:p-8">
          <PiggyBank className="h-10 w-10 text-muted-foreground" aria-hidden />
          <h2 className="text-lg font-semibold">{plan.relevantEarnings <= 0 ? "Add your pay first" : "No room left this year"}</h2>
          <p className="max-w-xl text-base text-muted-foreground">{plan.relevantEarnings <= 0 ? "Tax relief on pension payments is capped by your earnings, so the planner needs your pay." : "Your pension payments already use your annual allowance and any carry forward you entered."}</p>
          <Button asChild className="h-11"><Link href="/income">Go to Income <ArrowRight className="h-4 w-4" /></Link></Button>
        </CardContent></Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="What do you want the payment to do?">
            {modes.filter((m) => m.show).map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} onClick={() => setMode(m.id)} data-testid={`button-mode-${m.id}`}
                className={cn("rounded-lg border bg-card p-4 text-left hover-elevate", mode === m.id ? "border-primary ring-1 ring-primary" : "")}>
                <span className="block text-base font-semibold">{m.title}</span>
                <span className="mt-1 block text-sm text-muted-foreground">{m.sub}</span>
              </button>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
            <Card>
              <CardContent className="p-6 sm:p-8">
                {!owes && <p className="mb-4 rounded-md border bg-muted/50 p-3 text-sm">You have no bill to offset for {year}. A payment would still earn relief and could create a refund.</p>}
                {owes && !reached && <p className="mb-4 rounded-md border bg-muted/50 p-3 text-sm" data-testid="text-not-reachable">The most you can pay in with tax relief is {gbp0(plan.maxGross)} gross. That is not enough to {mode === "zero" ? "clear the whole bill" : "match the bill"}, so this shows the maximum.</p>}
                <p className="text-sm font-medium text-muted-foreground">Pay into your SIPP</p>
                <p className="tnum mt-1 text-xl font-bold sm:text-[2rem] sm:leading-tight" data-testid="text-sipp-net">{gbp0(point.net)}</p>
                <p className="mt-1 text-base text-muted-foreground">from your bank account{!yearClosed && <> by <strong className="text-foreground">{fmtDate(R.yearEnd)}</strong></>}.</p>

                {mode === "custom" && (
                  <div className="mt-6">
                    <label htmlFor="sipp-slider" className="text-sm font-medium">Amount going into the pension (gross): <span className="tnum">{gbp0(custom)}</span></label>
                    <Slider id="sipp-slider" className="mt-3 py-3" min={0} max={plan.maxGross} step={100} value={[custom]} onValueChange={(v) => setCustom(v[0])} data-testid="slider-sipp" aria-label="Gross pension contribution" />
                    <div className="flex justify-between text-xs text-muted-foreground"><span>£0</span><span>{gbp0(plan.maxGross)} max</span></div>
                  </div>
                )}

                <div className="mt-6 divide-y">
                  <Row label="HMRC adds to your pension" sub="20% basic rate relief, claimed by the SIPP provider" value={`+ ${gbp0(point.basicRelief)}`} />
                  <Row label="Total landing in your pension" value={gbp0(point.gross)} testId="text-sipp-gross" />
                  <Row label="Your Self Assessment bill drops by" sub="Extra relief, claimed through your return" value={gbp0(point.saSaving)} testId="text-sipp-saving" />
                  <Row strong label={point.balance > 0.5 ? "Bill left to pay" : point.balance < -0.5 ? "Refund from HMRC" : "Bill left to pay"} value={gbp(Math.abs(point.balance) < 0.5 ? 0 : Math.abs(point.balance))} testId="text-sipp-balance" />
                </div>
                <p className="mt-4 text-sm text-muted-foreground">Total tax relief {gbp0(point.totalRelief)}, which is {rate}% of what goes into the pension. After the lower bill, the payment really costs you <strong className="tnum text-foreground">{gbp0(point.netCost)}</strong>.</p>
                {!yearClosed && point.net > 0 && (
                  <Button variant="outline" className="mt-5 h-11" data-testid="button-record-sipp"
                    onClick={() => update((d) => { const y = d.years[year]; y.pensionNetPaid = Math.round((y.pensionNetPaid + point.net) * 100) / 100; y.pensionOneOffNet = Math.round((y.pensionOneOffNet + point.net) * 100) / 100; })}>
                    I have made this payment. Add it to my figures
                  </Button>
                )}
              </CardContent>
            </Card>

            <div className="space-y-6">
              <Card>
                <CardHeader className="pb-0"><CardTitle className="text-base">Bill left at each payment size</CardTitle></CardHeader>
                <CardContent className="pt-4">
                  <div className="h-56 w-full" data-testid="chart-sipp">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={plan.curve} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                        <XAxis dataKey="gross" type="number" domain={[0, plan.maxGross]} tickFormatter={(v) => `£${Math.round(v / 1000)}k`} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} stroke="hsl(var(--border))" />
                        <YAxis tickFormatter={(v) => `${v < 0 ? "-" : ""}£${Math.abs(Math.round(v / 100) / 10)}k`} tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} stroke="hsl(var(--border))" width={52} />
                        <Tooltip formatter={(v: number) => [gbp0(v), v < 0 ? "Refund" : "Bill left"]} labelFormatter={(v) => `Gross payment ${gbp0(Number(v))}`} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 6, fontSize: 13, color: "hsl(var(--popover-foreground))" }} />
                        <Area type="linear" dataKey="balance" stroke="hsl(var(--chart-1))" strokeWidth={2} fill="hsl(var(--chart-1))" fillOpacity={0.12} isAnimationActive={false} />
                        <ReferenceDot x={point.gross} y={point.balance} r={6} fill="hsl(var(--chart-2))" stroke="hsl(var(--card))" strokeWidth={2} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">Across: total going into the pension. Up: bill left. The dot is your selection.</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Your limits for {year}</CardTitle></CardHeader>
                <CardContent className="divide-y">
                  <Row label="Annual allowance" sub={plan.tapered ? "Reduced because of high income" : yearData.pensionCarryForward > 0 ? `Plus ${gbp0(yearData.pensionCarryForward)} carried forward` : undefined} value={gbp0(plan.annualAllowance)} />
                  <Row label="Already used" sub="Your payments, employer and salary sacrifice" value={gbp0(plan.existingGross + yearData.employerPension)} />
                  <Row label="Earnings limit on relief" sub="You only get relief up to your pay" value={gbp0(plan.relevantEarnings)} />
                  <Row strong label="Most you can add" sub={plan.limitedBy === "earnings" ? "Capped by your earnings" : "Capped by the annual allowance"} value={gbp0(plan.maxGross)} testId="text-sipp-max" />
                </CardContent>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Why the bill falls</CardTitle></CardHeader>
            <CardContent>
              <ul className="grid gap-x-10 gap-y-3 text-sm sm:grid-cols-2">
                <li><strong>Your basic rate band stretches.</strong> Each £1 going into the pension moves £1 of income from 40% tax to 20%.</li>
                <li><strong>Gains get the lower rate.</strong> Gains that fall inside the stretched band are taxed at 18% instead of 24%.</li>
                <li><strong>Allowance comes back.</strong> Between £100,000 and £125,140 the payment restores your Personal Allowance, worth up to 60% relief.</li>
                <li><strong>Child Benefit charge shrinks.</strong> The charge is based on income after pension payments.</li>
              </ul>
              <p className="mt-4 text-sm text-muted-foreground">This is arithmetic, not advice. Money in a pension is locked until at least age 55 (57 from 2028).</p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
