import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Plus, Trash2 } from "lucide-react";
import { useApp } from "@/lib/state";
import { NumField, TextField, Row } from "@/components/fields";
import { emptyEmployment, type Employment } from "@shared/model";
import { empBenefits, empExpenses, gbp, gbp0 } from "@shared/tax";
import { CLAIM_RATES, SOURCES } from "@shared/claims";

function Summary({ text }: { text: string }) {
  return <span className="ml-auto mr-3 hidden text-sm font-normal text-muted-foreground sm:inline">{text}</span>;
}

function CarHelper({ onUse }: { onUse: (v: number) => void }) {
  const { year } = useApp();
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState(0);
  const [pct, setPct] = useState(CLAIM_RATES[year].carPercentElectric);
  const [days, setDays] = useState(365);
  const [paid, setPaid] = useState(0);
  useEffect(() => { setPct(CLAIM_RATES[year].carPercentElectric); }, [year]);
  const result = Math.max(0, Math.floor(Math.floor(price * pct / 100) * Math.min(365, days) / 365) - paid);
  if (!open) return <Button type="button" variant="outline" className="h-11" onClick={() => setOpen(true)} data-testid="button-car-helper">No P11D? Work out the car figure</Button>;
  return (
    <div className="space-y-4 rounded-md border bg-muted/40 p-4" data-testid="car-helper">
      <p className="text-sm text-muted-foreground">A quick check for one car. Your P11D figure wins if you have one.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumField id="car-price" label="List price with extras" value={price} onChange={setPrice} hint="The ‘P11D value’ on your lease quote." />
        <NumField id="car-pct" prefix="" label="Tax percentage" value={pct} onChange={(v) => setPct(Math.min(37, v))} hint={`Fully electric cars are ${CLAIM_RATES[year].carPercentElectric}% in ${year}.`} />
        <NumField id="car-days" prefix="" label="Days you had the car" value={days} onChange={(v) => setDays(Math.min(365, Math.round(v)))} hint="365 for the whole tax year." />
        <NumField id="car-paid" label="What you paid for private use" value={paid} onChange={setPaid} hint="0 if nothing." />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto text-sm">Car benefit: <strong className="tnum text-base" data-testid="text-car-result">{gbp0(result)}</strong></p>
        <Button type="button" variant="ghost" className="h-11" onClick={() => setOpen(false)}>Close</Button>
        <Button type="button" className="h-11" disabled={result <= 0} onClick={() => { onUse(result); setOpen(false); }} data-testid="button-car-use">Use this figure</Button>
      </div>
      <p className="text-xs text-muted-foreground"><a href={SOURCES.carPercent.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">{SOURCES.carPercent.label}</a></p>
    </div>
  );
}

function EmploymentCard({ e, index, onChange, onRemove }: { e: Employment; index: number; onChange: (p: Partial<Employment>) => void; onRemove: () => void }) {
  const id = (k: string) => `emp${index}-${k}`;
  const tab = "h-11 flex-1 gap-2 px-2 data-[state=active]:shadow-none sm:flex-none sm:px-4";
  const amount = (v: number) => (v > 0 ? <span className="tnum hidden text-xs font-normal text-muted-foreground sm:inline">{gbp0(v)}</span> : null);
  return (
    <div className="rounded-md border p-4 sm:p-5" data-testid={`card-employment-${index}`}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold">{e.employer || `Employment ${index + 1}`}</h3>
        <Button variant="ghost" size="sm" className="h-11 text-muted-foreground" onClick={onRemove} data-testid={`button-remove-employment-${index}`}><Trash2 className="h-4 w-4" /> Remove</Button>
      </div>
      <Tabs defaultValue="pay">
        <TabsList className="h-auto w-full justify-start p-1 sm:w-auto">
          <TabsTrigger value="pay" className={tab} data-testid={`toggle-pay-${index}`}>Pay <span className="text-xs font-normal text-muted-foreground">P60</span></TabsTrigger>
          <TabsTrigger value="ben" className={tab} data-testid={`toggle-benefits-${index}`}>Benefits <span className="text-xs font-normal text-muted-foreground">P11D</span>{amount(empBenefits(e))}</TabsTrigger>
          <TabsTrigger value="exp" className={tab} data-testid={`toggle-expenses-${index}`}>Expenses{amount(empExpenses(e))}</TabsTrigger>
        </TabsList>

        <TabsContent value="pay" className="mt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id={id("employer")} label="Employer name" value={e.employer} onChange={(v) => onChange({ employer: v })} box="SA102 · 5" />
            <TextField id={id("payeRef")} label="Employer PAYE reference" value={e.payeRef} onChange={(v) => onChange({ payeRef: v })} box="SA102 · 4" placeholder="123/AB45678" hint="On your P60, top right." />
            <NumField id={id("pay")} label="Pay before tax" value={e.pay} onChange={(v) => onChange({ pay: v })} box="SA102 · 1" hint="P60: ‘Pay’ in ‘Final tax code’ section, total for the year." />
            <NumField id={id("tax")} label="Tax taken off" value={e.taxDeducted} onChange={(v) => onChange({ taxDeducted: v })} box="SA102 · 2" hint="P60: ‘Tax deducted’, total for the year." />
            <NumField id={id("tips")} label="Tips not on your P60" value={e.tips} onChange={(v) => onChange({ tips: v })} box="SA102 · 3" />
            <div className="flex min-h-11 items-center gap-3 self-end">
              <Switch id={id("director")} checked={e.director} onCheckedChange={(c) => onChange({ director: c })} data-testid={`switch-director-${index}`} />
              <Label htmlFor={id("director")} className="text-sm">I was a director of this company</Label>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="ben" className="mt-4 space-y-4">
          <div className="space-y-1 rounded-md border bg-muted/40 p-3 text-sm" data-testid={`note-p11d-${index}`}>
            <p><strong>Have a P11D?</strong> Copy each figure across. The box numbers printed on the P11D match the ones here.</p>
            <p className="text-muted-foreground"><strong className="text-foreground">No P11D?</strong> Your employer probably taxes benefits through payroll. Then they are already inside your P60 pay, so leave these at 0.</p>
          </div>
          <h4 className="text-sm font-semibold">Most common</h4>
          <div className="grid gap-4 sm:grid-cols-2">
            <NumField id={id("car")} label="Company car or van" value={e.benCar} onChange={(v) => onChange({ benCar: v })} box="SA102 · 9" hint="P11D section F for cars, G for vans." />
            <NumField id={id("med")} label="Private medical or dental insurance" value={e.benMedical} onChange={(v) => onChange({ benMedical: v })} box="SA102 · 11" hint="P11D section I." />
            <NumField id={id("fuel")} label="Fuel for company car or van" value={e.benFuel} onChange={(v) => onChange({ benFuel: v })} box="SA102 · 10" hint="P11D sections F and G. Only if your employer pays for private fuel." />
            <NumField id={id("benexp")} label="Expenses payments received" value={e.benExpenses} onChange={(v) => onChange({ benExpenses: v })} box="SA102 · 16" hint="P11D section N." />
          </div>
          <CarHelper onUse={(v) => onChange({ benCar: v })} />
          <h4 className="pt-2 text-sm font-semibold">Less common</h4>
          <div className="grid gap-4 sm:grid-cols-2">
            <NumField id={id("vouch")} label="Vouchers and credit cards" value={e.benVouchers} onChange={(v) => onChange({ benVouchers: v })} box="SA102 · 12" hint="P11D sections C and E." />
            <NumField id={id("goods")} label="Goods and other assets" value={e.benGoods} onChange={(v) => onChange({ benGoods: v })} box="SA102 · 13" hint="P11D sections A and L." />
            <NumField id={id("accom")} label="Accommodation" value={e.benAccommodation} onChange={(v) => onChange({ benAccommodation: v })} box="SA102 · 14" hint="P11D section D." />
            <NumField id={id("benother")} label="Other benefits and cheap loans" value={e.benOther} onChange={(v) => onChange({ benOther: v })} box="SA102 · 15" hint="Add up every figure marked 15 on your P11D." />
          </div>
        </TabsContent>

        <TabsContent value="exp" className="mt-4 space-y-4">
          <div className="flex flex-col gap-3 rounded-md border bg-muted/40 p-3 text-sm sm:flex-row sm:items-center">
            <p className="min-w-0 flex-1"><strong>Not sure what you can claim?</strong> The expenses finder asks yes or no questions and fills these in.</p>
            <Button asChild className="h-11 shrink-0 self-start sm:self-auto"><Link href="/expenses" data-testid={`link-finder-${index}`}>Open the finder</Link></Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <NumField id={id("travel")} label="Business travel" value={e.expTravel} onChange={(v) => onChange({ expTravel: v })} box="SA102 · 17" hint="Mileage shortfall, trains, hotels, work calls. Not commuting." />
            <NumField id={id("fixed")} label="Fixed deductions" value={e.expFixed} onChange={(v) => onChange({ expFixed: v })} box="SA102 · 18" hint="Flat rate for washing a uniform or keeping tools." />
            <NumField id={id("prof")} label="Professional fees and subscriptions" value={e.expProfessional} onChange={(v) => onChange({ expProfessional: v })} box="SA102 · 19" hint="Bodies on HMRC’s approved list." />
            <NumField id={id("expother")} label="Other expenses" value={e.expOther} onChange={(v) => onChange({ expOther: v })} box="SA102 · 20" hint="Working from home and equipment." />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function Income() {
  const { yearData: y, updateYear, update, state, year, tax } = useApp();
  const setEmp = (i: number, p: Partial<Employment>) => update((d) => { d.years[year].employments[i] = { ...d.years[year].employments[i], ...p }; });
  const totalDiv = y.dividendsUk + y.dividendsOther + y.dividendsForeign;
  const foreignPages = y.dividendsForeign > 0 && (y.dividendsForeign > 500 || totalDiv > 500);
  const fx = (b: string) => (foreignPages ? `SA106 · ${b}` : undefined);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <div className="min-w-0 space-y-4">
        <h1 className="text-xl font-semibold">Income and reliefs</h1>
        <p className="max-w-2xl text-base text-muted-foreground">Open one section at a time. Each field shows the box it feeds on the return. Whole pounds are fine.</p>
        <Accordion type="multiple" defaultValue={["employment"]} className="space-y-3">
          <AccordionItem value="details" className="rounded-lg border bg-card px-4 sm:px-6">
            <AccordionTrigger className="min-h-14 text-base font-semibold" data-testid="section-details">Your details<Summary text={state.profile.utr ? `UTR ${state.profile.utr}` : "Optional"} /></AccordionTrigger>
            <AccordionContent>
              <p className="mb-4 text-sm text-muted-foreground">Only used to print your name and references on the PDF forms.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="name" label="Full name" value={state.profile.name} onChange={(v) => update((d) => { d.profile.name = v; })} />
                <TextField id="dob" type="date" label="Date of birth" value={state.profile.dob} onChange={(v) => update((d) => { d.profile.dob = v; })} box="SA100 · TR 1 · 1" />
                <TextField id="utr" label="Unique Taxpayer Reference" value={state.profile.utr} onChange={(v) => update((d) => { d.profile.utr = v.replace(/\D/g, "").slice(0, 10); })} hint="10 digits, on letters from HMRC." />
                <TextField id="nino" label="National Insurance number" value={state.profile.nino} onChange={(v) => update((d) => { d.profile.nino = v.toUpperCase().replace(/\s/g, "").slice(0, 9); })} placeholder="QQ123456C" />
              </div>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="employment" className="rounded-lg border bg-card px-4 sm:px-6">
            <AccordionTrigger className="min-h-14 text-base font-semibold" data-testid="section-employment">Employment<Summary text={y.employments.length ? gbp0(tax.employmentIncome) : "Not added"} /></AccordionTrigger>
            <AccordionContent className="space-y-4">
              {y.employments.length === 0 && <p className="text-sm text-muted-foreground">Have your P60 to hand, and your P11D if you got one. If you had more than one job this year, add each one.</p>}
              {y.employments.map((e, i) => (
                <EmploymentCard key={e.id} e={e} index={i} onChange={(p) => setEmp(i, p)} onRemove={() => update((d) => { d.years[year].employments.splice(i, 1); })} />
              ))}
              <Button variant={y.employments.length ? "outline" : "default"} className="h-11" onClick={() => update((d) => { d.years[year].employments.push(emptyEmployment()); })} data-testid="button-add-employment"><Plus className="h-4 w-4" /> Add {y.employments.length ? "another job" : "a job"}</Button>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="interest" className="rounded-lg border bg-card px-4 sm:px-6">
            <AccordionTrigger className="min-h-14 text-base font-semibold" data-testid="section-interest">Savings interest<Summary text={gbp0(tax.savings)} /></AccordionTrigger>
            <AccordionContent>
              <p className="mb-4 text-sm text-muted-foreground">Leave out ISAs and Premium Bond prizes. Those are tax-free.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <NumField id="interestUk" label="UK bank and building society interest" value={y.interestUk} onChange={(v) => updateYear({ interestUk: v })} box="SA100 · TR 3 · 2" hint="The gross amount, with no tax taken off." />
                <NumField id="interestForeign" label="Foreign interest" value={y.interestForeign} onChange={(v) => updateYear({ interestForeign: v })} box="SA100 · TR 3 · 3" hint={y.interestForeign > 2000 ? "Over £2,000 needs the Foreign pages, which this app does not fill for interest." : "In pounds. Up to £2,000 goes on the main return."} />
                <NumField id="interestTaxedNet" label="Interest that already had tax taken off" value={y.interestTaxedNet} onChange={(v) => updateYear({ interestTaxedNet: v })} box="SA100 · TR 3 · 1" hint="Rare. Enter the net amount you received." />
              </div>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="dividends" className="rounded-lg border bg-card px-4 sm:px-6">
            <AccordionTrigger className="min-h-14 text-base font-semibold" data-testid="section-dividends">Dividends<Summary text={gbp0(tax.dividends)} /></AccordionTrigger>
            <AccordionContent>
              <div className="grid gap-4 sm:grid-cols-2">
                <NumField id="dividendsUk" label="Dividends from UK companies" value={y.dividendsUk} onChange={(v) => updateYear({ dividendsUk: v })} box="SA100 · TR 3 · 4" />
                <NumField id="dividendsOther" label="Dividends from funds and investment trusts" value={y.dividendsOther} onChange={(v) => updateYear({ dividendsOther: v })} box="SA100 · TR 3 · 5" hint="Include accumulation units that reinvest automatically." />
                <NumField id="dividendsForeign" label="Foreign dividends, before foreign tax" value={y.dividendsForeign} onChange={(v) => updateYear({ dividendsForeign: v })} box={fx("F 2 · B") ?? "SA100 · TR 3 · 6"} hint="For example dividends on US shares, converted to pounds." />
                <NumField id="dividendsForeignTax" label="Foreign tax taken off" value={y.dividendsForeignTax} onChange={(v) => updateYear({ dividendsForeignTax: v })} box={fx("F 2 · C") ?? "SA100 · TR 3 · 7"} hint="Usually 15% for US shares with a W-8BEN on file." />
                <TextField id="foreignCountry" label="Country code" value={y.foreignCountry} onChange={(v) => updateYear({ foreignCountry: v.toUpperCase().slice(0, 3) })} box={fx("F 2 · A")} hint="HMRC’s 3-letter code. USA for the United States." maxLength={3} />
              </div>
              {foreignPages && <p className="mt-4 rounded-md border bg-muted/50 p-3 text-sm">Your dividends are over £500, so HMRC wants the foreign ones on the <strong>Foreign pages (SA106)</strong>, not in box 6. The Return boxes page shows exactly what to enter.</p>}
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="other" className="rounded-lg border bg-card px-4 sm:px-6">
            <AccordionTrigger className="min-h-14 text-base font-semibold" data-testid="section-other">Other income<Summary text={gbp0(y.otherIncome)} /></AccordionTrigger>
            <AccordionContent>
              <div className="grid gap-4 sm:grid-cols-2">
                <NumField id="otherIncome" label="Other taxable income" value={y.otherIncome} onChange={(v) => updateYear({ otherIncome: v })} box="SA100 · TR 3 · 17" hint="Casual earnings and similar. Not rent or self-employment." />
                <NumField id="otherExpenses" label="Expenses against that income" value={y.otherExpenses} onChange={(v) => updateYear({ otherExpenses: v })} box="SA100 · TR 3 · 18" />
                <NumField id="otherTax" label="Tax already taken off it" value={y.otherTax} onChange={(v) => updateYear({ otherTax: v })} box="SA100 · TR 3 · 19" />
                <TextField id="otherDescription" label="What was it?" value={y.otherDescription} onChange={(v) => updateYear({ otherDescription: v })} box="SA100 · TR 3 · 21" />
              </div>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="reliefs" className="rounded-lg border bg-card px-4 sm:px-6">
            <AccordionTrigger className="min-h-14 text-base font-semibold" data-testid="section-reliefs">Pension and Gift Aid<Summary text={y.pensionNetPaid ? `${gbp0(y.pensionNetPaid)} paid in` : "None"} /></AccordionTrigger>
            <AccordionContent>
              <p className="mb-4 text-sm text-muted-foreground">Enter what left your bank account. Do not include pension taken from your pay before tax, or what your employer paid.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <NumField id="pensionNetPaid" label="Paid into your SIPP or personal pension" value={y.pensionNetPaid} onChange={(v) => updateYear({ pensionNetPaid: v })} box="SA100 · TR 4 · 1" hint={y.pensionNetPaid > 0 ? `Goes on the return as ${gbp0(Math.floor(y.pensionNetPaid / 0.8))} (your payment plus 20% relief).` : "The app grosses this up for the return."} />
                <NumField id="pensionOneOffNet" label="Of which one-off lump sums" value={y.pensionOneOffNet} onChange={(v) => updateYear({ pensionOneOffNet: Math.min(v, y.pensionNetPaid) })} box="SA100 · TR 4 · 1.1" hint="Payments you will not repeat next year." />
                <NumField id="employerPension" label="Employer and salary-sacrifice pension" value={y.employerPension} onChange={(v) => updateYear({ employerPension: v })} hint="Not on the return. Used to check your £60,000 annual allowance." />
                <NumField id="pensionCarryForward" label="Unused allowance from the last 3 years" value={y.pensionCarryForward} onChange={(v) => updateYear({ pensionCarryForward: v })} hint="Optional. Lets the SIPP planner go above this year’s allowance." />
                <NumField id="giftAidNet" label="Gift Aid donations" value={y.giftAidNet} onChange={(v) => updateYear({ giftAidNet: v })} box="SA100 · TR 4 · 5" hint="The amount you actually gave." />
                <NumField id="giftAidOneOff" label="Of which one-off donations" value={y.giftAidOneOff} onChange={(v) => updateYear({ giftAidOneOff: Math.min(v, y.giftAidNet) })} box="SA100 · TR 4 · 6" />
              </div>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="child" className="rounded-lg border bg-card px-4 sm:px-6">
            <AccordionTrigger className="min-h-14 text-base font-semibold" data-testid="section-child">Child Benefit and payments made<Summary text={y.childBenefit ? gbp0(y.childBenefit) : "None"} /></AccordionTrigger>
            <AccordionContent>
              <div className="grid gap-4 sm:grid-cols-2">
                <NumField id="childBenefit" label="Child Benefit received in the year" value={y.childBenefit} onChange={(v) => updateYear({ childBenefit: v })} box="SA100 · TR 5 · 1" hint="Only matters if your income is over £60,000 and higher than your partner’s." />
                <NumField id="childCount" label="Number of children" prefix="" value={y.childCount} onChange={(v) => updateYear({ childCount: Math.round(v) })} box="SA100 · TR 5 · 2" />
                <NumField id="paidOnAccount" label="Payments on account already made" value={y.paidOnAccount} onChange={(v) => updateYear({ paidOnAccount: v })} hint="Advance payments you made towards this tax year. Not entered on the return." />
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>

      <aside className="lg:sticky lg:top-32 lg:self-start">
        <Card>
          <CardContent className="p-5">
            <p className="text-sm font-medium text-muted-foreground">{tax.balance > 0.5 ? "You owe" : tax.balance < -0.5 ? "Refund" : "Balance"}</p>
            <p className="tnum text-xl font-bold" data-testid="text-side-balance">{gbp(Math.abs(tax.balance))}</p>
            <div className="mt-3 divide-y">
              <Row label="Income tax" value={gbp0(tax.incomeTax - tax.foreignTaxCredit)} />
              {tax.hicbc > 0 && <Row label="Child Benefit charge" value={gbp0(tax.hicbc)} />}
              <Row label="Capital gains tax" value={gbp0(tax.cgt)} />
              <Row label="Already paid" value={gbp0(-tax.taxDeducted - tax.paidOnAccount)} />
            </div>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
