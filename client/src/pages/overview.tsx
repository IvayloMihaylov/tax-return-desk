import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ArrowRight, CheckCircle2, Circle, FileSpreadsheet, Sparkles } from "lucide-react";
import { useApp, fmtDate } from "@/lib/state";
import { Row } from "@/components/fields";
import { exampleState } from "@shared/model";
import { RATES, gbp, gbp0 } from "@shared/tax";
import { cn } from "@/lib/utils";
import { reviewPrompt, useAssistant } from "@/lib/assistant";

function EmptyStart() {
  const { replaceAll } = useApp();
  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-4 p-6 sm:p-8">
        <FileSpreadsheet className="h-10 w-10 text-muted-foreground" aria-hidden />
        <div className="space-y-2">
          <h1 className="text-xl font-semibold">Start with your P60</h1>
          <p className="max-w-xl text-base text-muted-foreground">Three steps, in any order. The tax due updates as you type.</p>
        </div>
        <ol className="space-y-2 text-base">
          <li><span className="mr-2 font-mono text-sm text-muted-foreground">1</span>Add your pay, interest and dividends.</li>
          <li><span className="mr-2 font-mono text-sm text-muted-foreground">2</span>Add your share or crypto trades.</li>
          <li><span className="mr-2 font-mono text-sm text-muted-foreground">3</span>Copy each figure into its box on the return.</li>
        </ol>
        <div className="flex flex-wrap gap-3 pt-2">
          <Button asChild className="h-11" data-testid="button-start-income"><Link href="/income">Add my income <ArrowRight className="h-4 w-4" /></Link></Button>
          <Button variant="outline" className="h-11" onClick={() => replaceAll(exampleState())} data-testid="button-load-example">Load example figures</Button>
        </div>
        <p className="text-sm text-muted-foreground">The example is made-up data so you can see how everything works. You can clear it later from Return boxes.</p>
      </CardContent>
    </Card>
  );
}

export default function Overview() {
  const { tax, year, gains, yearData, isEmpty, ret, yearClosed, state } = useApp();
  const { ask } = useAssistant();
  if (isEmpty) return <EmptyStart />;
  const R = RATES[year];
  const today = new Date().toISOString().slice(0, 10);
  const owes = tax.balance > 0.5;
  const refund = tax.balance < -0.5;
  const paperPassed = today > R.filingPaper;
  const nextYear = `${Number(year.slice(0, 4)) + 1}–${String(Number(year.slice(0, 4)) + 2).slice(2)}`;
  const steps = [
    { done: yearData.employments.length > 0, label: "Add your pay and tax from your P60", href: "/income" },
    { done: state.trades.length > 0, label: "Add your trades", href: "/trades" },
    { done: yearData.pensionNetPaid > 0 || !owes, label: yearClosed ? "See what a SIPP payment would have saved" : "Check how much to pay into your SIPP", href: "/sipp" },
    { done: false, label: "Copy the figures into your return", href: "/boxes" },
  ];

  return (
    <div className="space-y-6">
      <h1 className="sr-only">Overview</h1>
      <Card>
        <CardContent className="grid gap-6 p-6 sm:p-8 md:grid-cols-[1.2fr_1fr] md:gap-10">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{owes ? "You owe" : refund ? "HMRC owes you" : "Nothing more to pay"}</p>
            <p data-testid="text-balance" className={cn("tnum mt-1 text-xl font-bold sm:text-[2rem] sm:leading-tight", refund && "text-primary")}>{gbp(Math.abs(tax.balance))}</p>
            <p className="mt-2 text-base text-muted-foreground">
              {owes && <>Pay by <strong className="text-foreground">{fmtDate(R.payBy)}</strong>.</>}
              {refund && <>You have paid more tax than this year needs. Claim it on page TR 6 of the return.</>}
              {!owes && !refund && <>Tax already taken from your pay covers this year.</>}
            </p>
            {tax.poaRequired && (
              <div className="mt-4 rounded-md border bg-muted/50 p-4 text-sm" data-testid="text-poa">
                <p className="font-semibold">HMRC will also ask for payments on account for {nextYear}</p>
                <p className="mt-1 text-muted-foreground">
                  {gbp(tax.poaEach)} with your {fmtDate(R.payBy)} payment, and {gbp(tax.poaEach)} by {fmtDate(R.poa2)}. So the January total is <strong className="tnum text-foreground">{gbp(tax.dueJanuary)}</strong>. These are advance payments, not extra tax.
                </p>
              </div>
            )}
          </div>
          <div>
            <h2 className="text-sm font-semibold">How it adds up</h2>
            <div className="mt-1 divide-y">
              <Row label="Income tax" value={gbp(tax.incomeTax)} testId="text-income-tax" />
              {tax.foreignTaxCredit > 0 && <Row label="Foreign tax credit" value={gbp(-tax.foreignTaxCredit)} />}
              {tax.hicbc > 0 && <Row label="Child Benefit charge" sub={`${tax.hicbcPercent}% of your Child Benefit`} value={gbp(tax.hicbc)} />}
              <Row label="Capital gains tax" sub={gains.count ? `${gains.count} disposal${gains.count === 1 ? "" : "s"}` : "No disposals this year"} value={gbp(tax.cgt)} testId="text-cgt" />
              <Row label="Tax already paid (PAYE and at source)" value={gbp(-tax.taxDeducted)} />
              {tax.paidOnAccount > 0 && <Row label="Payments on account already made" value={gbp(-tax.paidOnAccount)} />}
              <Row strong label={owes ? "Left to pay" : refund ? "Refund" : "Balance"} value={gbp(Math.abs(tax.balance))} />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:px-6" data-testid="card-ai-tips">
          <Sparkles className="hidden h-5 w-5 shrink-0 text-primary sm:block" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">Get tips on this return</h2>
            <p className="text-sm text-muted-foreground">The assistant checks your figures for missed reliefs and things that look odd.</p>
          </div>
          <Button variant="outline" className="h-11 shrink-0 self-start sm:self-auto" onClick={() => ask(reviewPrompt(year))} data-testid="button-ai-review">Review my return</Button>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader className="pb-2"><CardTitle className="text-base">Next steps</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-1">
              {steps.map((s) => (
                <li key={s.href}>
                  <Link href={s.href} className="flex min-h-11 items-center gap-3 rounded-md px-2 py-2 text-sm hover-elevate" data-testid={`link-step-${s.href.slice(1)}`}>
                    {s.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-primary" /> : <Circle className="h-5 w-5 shrink-0 text-muted-foreground" />}
                    <span className={cn("flex-1", s.done && "text-muted-foreground")}>{s.label}</span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card className="lg:col-span-1">
          <CardHeader className="pb-2"><CardTitle className="text-base">Dates for {year}</CardTitle></CardHeader>
          <CardContent className="divide-y">
            <Row label="Paper return" sub={paperPassed ? "This date has passed. File online instead." : "Post so it arrives by this date"} value={fmtDate(R.filingPaper)} muted={paperPassed} />
            <Row label="Online return" sub={today > R.filingOnline ? "This date has passed" : "File and pay by this date"} value={fmtDate(R.filingOnline)} strong={paperPassed && today <= R.filingOnline} />
            <Row label="SIPP payments count until" sub={yearClosed ? "This tax year has closed" : "Must reach your pension by this date"} value={fmtDate(R.yearEnd)} muted={yearClosed} />
          </CardContent>
        </Card>

        <Card className="lg:col-span-1">
          <CardHeader className="pb-2"><CardTitle className="text-base">Your income</CardTitle></CardHeader>
          <CardContent className="divide-y">
            <Row label="Pay and benefits" value={gbp0(tax.employmentIncome)} />
            <Row label="Savings interest" value={gbp0(tax.savings)} />
            <Row label="Dividends" value={gbp0(tax.dividends)} />
            <Row label="Tax-free Personal Allowance" sub={tax.personalAllowance < R.personalAllowance ? "Reduced because income is over £100,000" : undefined} value={gbp0(tax.personalAllowance)} />
            <Row strong label="Taxable income" value={gbp0(tax.taxableIncome)} />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Where the income tax comes from</CardTitle></CardHeader>
        <CardContent>
          {tax.lines.length === 0 ? (
            <p className="text-sm text-muted-foreground">No taxable income yet. Add your pay on the Income page.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b text-left text-muted-foreground"><th className="py-2 pr-4 font-medium">Slice of income</th><th className="py-2 pr-4 text-right font-medium">Amount</th><th className="py-2 pr-4 text-right font-medium">Rate</th><th className="py-2 text-right font-medium">Tax</th></tr></thead>
                <tbody>
                  {tax.lines.map((l, i) => (
                    <tr key={i} className="border-b last:border-0"><td className="py-2 pr-4">{l.label}</td><td className="tnum py-2 pr-4 text-right">{gbp0(l.amount)}</td><td className="tnum py-2 pr-4 text-right">{(l.rate * 100).toFixed(2).replace(/\.?0+$/, "")}%</td><td className="tnum py-2 text-right">{gbp(l.tax)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {gains.count > 0 && (
            <>
              <Separator className="my-4" />
              <div className="grid gap-x-10 sm:grid-cols-2">
                <div className="divide-y">
                  <Row label="Gains this year" value={gbp0(tax.cgGains)} />
                  <Row label="Losses this year" value={gbp0(-tax.cgLosses)} />
                  {tax.cgLossesBfUsed > 0 && <Row label="Earlier losses used" value={gbp0(-tax.cgLossesBfUsed)} />}
                  <Row label="Tax-free allowance used" value={gbp0(-tax.cgAeaUsed)} />
                </div>
                <div className="divide-y">
                  <Row label="Taxable gains" value={gbp0(tax.cgTaxable)} />
                  <Row label="Taxed at 18%" value={gbp0(tax.cgAtLower)} />
                  <Row label="Taxed at 24%" value={gbp0(tax.cgAtHigher)} />
                  <Row strong label="Capital gains tax" value={gbp(tax.cgt)} />
                </div>
              </div>
            </>
          )}
          {ret.needsCgPages && <p className="mt-4 text-sm text-muted-foreground">You need the Capital Gains Tax summary pages (SA108) because {ret.cgReasons.join(" and ")}.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
