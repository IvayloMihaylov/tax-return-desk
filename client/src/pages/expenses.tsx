import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Check, CircleSlash, ExternalLink } from "lucide-react";
import { useApp } from "@/lib/state";
import { BoxTag, NumField, Row } from "@/components/fields";
import { assessClaims, FIELD_BOX, SOURCES, type ClaimAnswers, type ClaimItem, type ExpenseField, type Source, type TopicId, type YN } from "@shared/claims";
import { computeTax, gbp, gbp0 } from "@shared/tax";
import { toGbp } from "@shared/cgt";
import type { YearData } from "@shared/model";

const FIELDS: ExpenseField[] = ["expTravel", "expFixed", "expProfessional", "expOther"];
const TOPIC_YN: Record<TopicId, keyof ClaimAnswers> = { wfh: "wfh", ownCar: "ownCar", companyCar: "companyCar", travel: "travel", fees: "fees", uniform: "uniform", equipment: "equipment", calls: "calls" };

function Src({ s }: { s: Source }) {
  return <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline decoration-border underline-offset-4 hover:decoration-foreground">{s.label}<ExternalLink className="h-3 w-3 shrink-0" aria-hidden /></a>;
}

function YesNo({ id, value, onChange, label }: { id: string; value: YN; onChange: (v: YN) => void; label: string }) {
  return (
    <div className="grid w-full max-w-xs grid-cols-2 gap-2" role="radiogroup" aria-label={label}>
      {(["yes", "no"] as const).map((v) => (
        <Button key={v} type="button" role="radio" aria-checked={value === v} variant={value === v ? "default" : "outline"} className="h-11" onClick={() => onChange(value === v ? "" : v)} data-testid={`q-${id}-${v}`}>{v === "yes" ? "Yes" : "No"}</Button>
      ))}
    </div>
  );
}

function Verdict({ item, saving }: { item: ClaimItem; saving: number | null }) {
  if (item.status === "open") return item.text ? <p className="text-sm font-medium" data-testid={`verdict-${item.id}`} data-status="open">{item.text}</p> : null;
  if (item.status === "none") return <p className="text-sm text-muted-foreground" data-testid={`verdict-${item.id}`} data-status="none">{item.text}</p>;
  if (item.status === "blocked") {
    return (
      <div className="flex gap-3 rounded-md border bg-muted/50 p-3 text-sm" data-testid={`verdict-${item.id}`} data-status="blocked">
        <CircleSlash className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <div><p className="font-semibold">Cannot claim</p><p className="mt-0.5 text-muted-foreground">{item.text}</p></div>
      </div>
    );
  }
  return (
    <div className="flex gap-3 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm" data-testid={`verdict-${item.id}`} data-status="claim">
      <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 space-y-1">
        <p className="flex flex-wrap items-center gap-2 text-base font-semibold"><span className="tnum">Claim {gbp(item.amount)}</span><BoxTag>SA102 · {FIELD_BOX[item.field].box}</BoxTag></p>
        <p>{item.text}</p>
        {item.working && <p className="tnum text-muted-foreground">{item.working}</p>}
        {saving !== null && saving > 0.5 && <p className="tnum font-medium">Cuts your tax by about {gbp0(saving)}.</p>}
        {item.keep && <p className="text-muted-foreground">{item.keep}</p>}
      </div>
    </div>
  );
}

function Topic({ id, title, question, hint, yn, setYn, item, saving, sources, children }: { id: TopicId; title: string; question: string; hint?: ReactNode; yn: YN; setYn: (v: YN) => void; item: ClaimItem; saving: number | null; sources: Source[]; children?: ReactNode }) {
  return (
    <Card data-testid={`topic-${id}`}>
      <CardContent className="space-y-4 p-5 sm:p-6">
        <div className="space-y-1">
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="text-base">{question}</p>
          {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
        </div>
        <YesNo id={id} value={yn} onChange={setYn} label={question} />
        {yn === "yes" && children}
        <Verdict item={item} saving={saving} />
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">{sources.map((s) => <Src key={s.url} s={s} />)}</p>
      </CardContent>
    </Card>
  );
}

export default function Expenses() {
  const { yearData: y, year, update, state, gains } = useApp();
  const [job, setJob] = useState(0);
  const a = y.claims;
  const set = (patch: Partial<ClaimAnswers>) => update((d) => { d.years[year].claims = { ...d.years[year].claims, ...patch }; });
  const res = assessClaims(year, a);
  const jobIndex = Math.min(job, Math.max(0, y.employments.length - 1));
  const emp = y.employments[jobIndex];

  // Tax saved, measured against a return with no expenses on this job.
  const withExp = (vals: Partial<Record<ExpenseField, number>>): YearData => ({ ...y, employments: y.employments.map((e, i) => (i === jobIndex ? { ...e, expTravel: 0, expFixed: 0, expProfessional: 0, expOther: 0, ...vals } : e)) });
  const base = emp ? computeTax(year, withExp({}), gains).balance : 0;
  const savingFor = (vals: Partial<Record<ExpenseField, number>>) => (emp ? base - computeTax(year, withExp(vals), gains).balance : null);
  const itemSaving = (id: TopicId) => { const it = res.items[id]; return it.status === "claim" ? savingFor({ [it.field]: it.amount }) : null; };
  const totalSaving = savingFor(res.totals);

  const pending = FIELDS.filter((f) => res.checked[f] && emp && Math.abs((emp[f] || 0) - res.totals[f]) > 0.004);
  const anyChecked = FIELDS.some((f) => res.checked[f]);
  const apply = () => update((d) => { const e = d.years[year].employments[jobIndex]; if (!e) return; for (const f of FIELDS) if (res.checked[f]) e[f] = res.totals[f]; });
  const noToRest = () => set(Object.fromEntries((Object.keys(TOPIC_YN) as TopicId[]).filter((t) => a[TOPIC_YN[t]] === "").map((t) => [TOPIC_YN[t], "no"])) as Partial<ClaimAnswers>);

  const fees = state.trades.reduce((s, t) => s + toGbp(t.fees, t.fxRate), 0);
  const wfhOpen = year === "2025-26";
  const topic = (id: TopicId) => ({ id, yn: a[TOPIC_YN[id]] as YN, setYn: (v: YN) => set({ [TOPIC_YN[id]]: v } as Partial<ClaimAnswers>), item: res.items[id], saving: itemSaving(id) });

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="min-w-0 space-y-4">
        <div className="space-y-2">
          <h1 className="text-xl font-semibold">Expenses finder</h1>
          <p className="max-w-2xl text-base text-muted-foreground">Answer yes or no. The app tells you what an employee can claim for {year}, which box it goes in, and what HMRC will refuse.</p>
          <p className="text-sm text-muted-foreground" data-testid="text-finder-progress" aria-live="polite">{res.answered} of {res.topics} answered</p>
        </div>

        <Topic {...topic("wfh")} title="Working from home" question={`Did you work from home in ${year}?`} sources={[SOURCES.wfh, SOURCES.wfhEnd]}>
          {wfhOpen && (
            <div className="space-y-4 border-l-2 pl-4">
              <div className="space-y-2">
                <p className="text-base">Do you <strong>have to</strong> work from home?</p>
                <p className="text-sm text-muted-foreground">Yes only if your employer has no office you can use, or the job means living too far from one. If you could go in but choose not to, answer No.</p>
                <YesNo id="wfhRequired" value={a.wfhRequired} onChange={(v) => set({ wfhRequired: v })} label="Do you have to work from home?" />
              </div>
              {a.wfhRequired === "yes" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <NumField id="claim-wfhWeeks" prefix="" label="Weeks worked from home" value={a.wfhWeeks} onChange={(v) => set({ wfhWeeks: Math.min(52, Math.round(v)) })} hint="Up to 52. Leave out holiday weeks." />
                  <NumField id="claim-wfhEmployerPaid" label="Homeworking allowance from your employer" value={a.wfhEmployerPaid} onChange={(v) => set({ wfhEmployerPaid: v })} hint="Total for the year. 0 if none." />
                  <NumField id="claim-wfhExact" label="Exact extra gas and electricity (optional)" value={a.wfhExact} onChange={(v) => set({ wfhExact: v })} hint="Only the extra cost of your work area, and only if you have the bills. Otherwise the app uses £6 a week." className="sm:col-span-2" />
                </div>
              )}
            </div>
          )}
        </Topic>

        <Topic {...topic("ownCar")} title="Driving your own car for work" question="Did you drive your own car on business trips?" hint="Trips to customers, sites or a temporary workplace. Not your normal commute." sources={[SOURCES.vehicles, SOURCES.mileage]}>
          <div className="grid gap-4 sm:grid-cols-2">
            <NumField id="claim-ownCarMiles" prefix="" label="Business miles in the year" value={a.ownCarMiles} onChange={(v) => set({ ownCarMiles: Math.round(v) })} />
            <NumField id="claim-ownCarPaid" label="Mileage your employer paid you" value={a.ownCarPaid} onChange={(v) => set({ ownCarPaid: v })} hint="0 if none." />
          </div>
        </Topic>

        <Topic {...topic("companyCar")} title="Business trips in a company car" question="Did you pay for fuel or electricity for business trips, and not get it all back?" hint="Only the business share. Private miles and commuting do not count." sources={[SOURCES.vehicles]}>
          <div className="grid gap-4 sm:grid-cols-2">
            <NumField id="claim-companyCarCost" label="Cost of fuel or charging for business trips" value={a.companyCarCost} onChange={(v) => set({ companyCarCost: v })} />
            <NumField id="claim-companyCarPaid" label="Amount your employer paid back" value={a.companyCarPaid} onChange={(v) => set({ companyCarPaid: v })} hint="0 if none." />
          </div>
        </Topic>

        <Topic {...topic("travel")} title="Trains, hotels and meals" question="Did you pay for other work travel that was not paid back?" hint="Public transport, hotels, meals on overnight trips, parking, tolls and the congestion charge. Not your normal commute." sources={[SOURCES.travel]}>
          <NumField id="claim-travelCost" label="Amount you paid and did not get back" value={a.travelCost} onChange={(v) => set({ travelCost: v })} className="sm:max-w-xs" />
        </Topic>

        <Topic {...topic("fees")} title="Professional fees and subscriptions" question="Do you pay a professional body yourself because your job needs it?" hint="The body must be on HMRC’s approved list. BCS and the IET are on it. Exam and certification fees do not count." sources={[SOURCES.fees, SOURCES.list3]}>
          <NumField id="claim-feesAmount" label="Fees you paid in the year" value={a.feesAmount} onChange={(v) => set({ feesAmount: v })} className="sm:max-w-xs" />
        </Topic>

        <Topic {...topic("uniform")} title="Uniform and washing" question="Do you have to wear a uniform or protective clothing, and wash it yourself?" hint="A uniform marks you out for the job, like a branded shirt or hi-vis. Ordinary smart or casual clothes do not count." sources={[SOURCES.uniform, SOURCES.flatRate]}>
          <NumField id="claim-uniformRate" label="Flat rate for your job" value={a.uniformRate} onChange={(v) => set({ uniformRate: v })} hint="£60 unless your job has its own rate on HMRC’s list." className="sm:max-w-xs" />
        </Topic>

        <Topic {...topic("equipment")} title="Tools and equipment" question="Did you have to buy equipment for work that your employer did not provide or pay back?" hint="It has to be something the job needs, with no real private use." sources={[SOURCES.equipment]}>
          <NumField id="claim-equipmentAmount" label="Amount you paid" value={a.equipmentAmount} onChange={(v) => set({ equipmentAmount: v })} className="sm:max-w-xs" />
        </Topic>

        <Topic {...topic("calls")} title="Work phone calls" question="Did you pay for work calls on your own phone?" hint="Only calls that cost extra. Not line rental, your monthly plan or broadband." sources={[SOURCES.overview]}>
          <NumField id="claim-callsAmount" label="Cost of the work calls" value={a.callsAmount} onChange={(v) => set({ callsAmount: v })} className="sm:max-w-xs" />
        </Topic>

        <Card data-testid="topic-investing">
          <CardContent className="space-y-4 p-5 sm:p-6">
            <div className="space-y-1">
              <h2 className="text-base font-semibold">Your share and crypto trading</h2>
              <p className="text-base">HMRC treats a person buying and selling investments as an investor, not a business. Gains fall under Capital Gains Tax, and only a short list of costs counts.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
                <p className="font-semibold">Counts</p>
                <ul className="mt-1 list-disc space-y-1 pl-5"><li>Broker commission and dealing fees</li><li>Stamp Duty on purchases</li></ul>
                <p className="tnum mt-2 text-muted-foreground" data-testid="text-trade-fees">{state.trades.length ? `You have ${gbp(fees)} of fees on ${state.trades.length} trades. They are already taken off your gains.` : "Enter them in the fees field of each trade. They come off your gains."}</p>
              </div>
              <div className="rounded-md border bg-muted/50 p-3 text-sm">
                <p className="font-semibold">Does not count</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground"><li>Data feeds, charting tools and newsletters</li><li>Computers, screens and home office costs</li><li>Platform or custody fees not tied to one trade</li><li>Interest on money borrowed to invest</li></ul>
              </div>
            </div>
            <div className="space-y-2 border-t pt-4">
              <p className="text-base">Do you also earn money on the side from something else, like freelance work or selling things?</p>
              <YesNo id="sideIncome" value={a.sideIncome} onChange={(v) => set({ sideIncome: v })} label="Other side income" />
              {a.sideIncome === "yes" && (
                <div className="rounded-md border bg-muted/50 p-3 text-sm" data-testid="verdict-sideIncome">
                  <p><strong>Up to £1,000 of sales a year is tax-free</strong> under the trading allowance, with nothing to claim.</p>
                  <p className="mt-1 text-muted-foreground">Above that you need the Self-employment pages (SA103). There you can claim business costs, including a home flat rate of £10 to £26 a month. This app does not fill in those pages yet.</p>
                </div>
              )}
            </div>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><Src s={SOURCES.shares} /><Src s={SOURCES.cgCosts} /><Src s={SOURCES.notTrade} /><Src s={SOURCES.crypto} />{a.sideIncome === "yes" && <><Src s={SOURCES.selfEmployed} /><Src s={SOURCES.simplified} /></>}</p>
          </CardContent>
        </Card>

        <Card data-testid="card-never">
          <CardContent className="space-y-3 p-5 sm:p-6">
            <h2 className="text-base font-semibold">HMRC always says no to these</h2>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
              <li>Travel to your normal office, even if you mostly work from home</li>
              <li>Rent, mortgage, council tax and broadband</li>
              <li>Ordinary clothes, even if you only wear them for work</li>
              <li>Courses and exam fees, unless training is itself a duty in your contract</li>
              <li>Anything your employer paid for or paid back</li>
            </ul>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><Src s={SOURCES.overview} /><Src s={SOURCES.training} /></p>
          </CardContent>
        </Card>
      </div>

      <aside className="lg:sticky lg:top-32 lg:self-start">
        <Card data-testid="card-finder-summary">
          <CardContent className="space-y-4 p-5">
            <div>
              <p className="text-sm font-medium text-muted-foreground">You can claim</p>
              <p className="tnum text-xl font-bold" data-testid="text-finder-total">{gbp(res.total)}</p>
              {totalSaving !== null && totalSaving > 0.5 && <p className="tnum text-sm text-muted-foreground" data-testid="text-finder-saving">Cuts your tax by about <strong className="text-foreground">{gbp0(totalSaving)}</strong></p>}
            </div>
            {!emp ? (
              <div className="space-y-3 text-sm">
                <p className="text-muted-foreground">Add your job first. Then the app can show the tax saved and put these in your return.</p>
                <Button asChild variant="outline" className="h-11 w-full"><Link href="/income" data-testid="link-add-job">Go to Income</Link></Button>
              </div>
            ) : (
              <>
                {y.employments.length > 1 && (
                  <Select value={String(jobIndex)} onValueChange={(v) => setJob(Number(v))}>
                    <SelectTrigger className="h-11" aria-label="Which job" data-testid="select-finder-job"><SelectValue /></SelectTrigger>
                    <SelectContent>{y.employments.map((e, i) => <SelectItem key={e.id} value={String(i)}>{e.employer || `Employment ${i + 1}`}</SelectItem>)}</SelectContent>
                  </Select>
                )}
                <div className="divide-y">
                  {FIELDS.map((f) => (
                    <Row key={f} label={<span className="flex flex-wrap items-center gap-2">{FIELD_BOX[f].label} <BoxTag>{FIELD_BOX[f].box}</BoxTag></span>}
                      sub={!res.checked[f] ? `Not finished. Return keeps ${gbp0(emp[f])}.` : Math.abs(emp[f] - res.totals[f]) > 0.004 ? `Return has ${gbp(emp[f])} now` : "Matches your return"}
                      value={res.checked[f] ? gbp(res.totals[f]) : "…"} testId={`text-finder-${f}`} />
                  ))}
                </div>
                {res.answered < res.topics && <Button variant="outline" className="h-11 w-full" onClick={noToRest} data-testid="button-no-to-rest">Answer No to the rest</Button>}
                {pending.length === 0 && anyChecked
                  ? <p className="flex min-h-11 items-center gap-2 text-sm font-semibold" role="status" data-testid="text-claims-applied"><Check className="h-4 w-4 text-primary" aria-hidden /> Your return matches these figures</p>
                  : <Button className="h-11 w-full" disabled={pending.length === 0} onClick={apply} data-testid="button-apply-claims">{pending.length ? "Put these in my return" : "Answer a question first"}</Button>}
                <p className="text-sm text-muted-foreground">This replaces boxes 17 to 20 for {emp.employer || "this job"} once every question for that box is answered. You can still edit them on the Income page.</p>
              </>
            )}
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
