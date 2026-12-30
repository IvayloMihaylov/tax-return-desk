// What the AI assistant is told: how to answer, this year's rates, and the person's figures
// with everything that identifies them removed. Shared by the server and the browser.
import { TAX_YEARS, type AppState, type TaxYear } from "./model";
import { buildReturn } from "./boxes";
import { RATES, planSipp, gbp } from "./tax";
import { assessClaims, CLAIM_RATES } from "./claims";

const PAGES: Record<string, string> = {
  "/": "Overview", "/income": "Income", "/expenses": "Expenses", "/trades": "Trades", "/sipp": "SIPP planner", "/boxes": "Return boxes",
};

const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;
const money = (n: number) => gbp(n, Number.isInteger(n) ? 0 : 2);

/** A copy of the saved figures with everything that identifies the person removed. */
function anonymise(state: AppState): AppState {
  const s: AppState = JSON.parse(JSON.stringify(state));
  for (const k of Object.keys(s.profile) as (keyof typeof s.profile)[]) (s.profile as any)[k] = typeof s.profile[k] === "string" ? "" : s.profile[k];
  for (const y of TAX_YEARS) {
    s.years[y].otherDescription = "";
    s.years[y].employments.forEach((e) => { e.employer = ""; e.payeRef = ""; });
  }
  for (const t of s.trades) t.note = "";
  return s;
}

function figuresFor(state: AppState, year: TaxYear): string {
  const s = anonymise(state);
  const y = s.years[year];
  const ret = buildReturn(s, year);
  const t = ret.tax;
  const g = ret.gains;
  const out: string[] = [];
  const empty = y.employments.length === 0 && s.trades.length === 0 && t.totalIncome === 0;
  if (empty) return "The person has not entered any figures for this tax year yet. Say so if they ask about their own numbers, and point them to the Income and Trades pages.";

  out.push("## Tax calculation (worked out by the app)");
  out.push(`- Employment income after benefits and expenses: ${money(t.employmentIncome)} across ${y.employments.length} job(s)`);
  out.push(`- Savings interest: ${money(t.savings)}. Dividends: ${money(t.dividends)}. Total income: ${money(t.totalIncome)}`);
  out.push(`- Personal Allowance used: ${money(t.personalAllowance)}. Adjusted net income: ${money(t.adjustedNetIncome)}. Taxable income: ${money(t.taxableIncome)}`);
  out.push(`- Highest income tax band reached: ${t.marginalBand}`);
  for (const l of t.lines) if (l.amount > 0) out.push(`  - ${l.label}: ${money(l.amount)} at ${pct(l.rate)} = ${money(l.tax)}`);
  out.push(`- Income tax: ${money(t.incomeTax)}${t.foreignTaxCredit ? `. Foreign tax credit: ${money(t.foreignTaxCredit)}` : ""}${t.hicbc ? `. High Income Child Benefit Charge: ${money(t.hicbc)} (${t.hicbcPercent}%)` : ""}`);
  out.push(`- Capital Gains Tax: ${money(t.cgt)} (gains ${money(t.cgGains)}, losses ${money(t.cgLosses)}, brought-forward losses used ${money(t.cgLossesBfUsed)}, annual exempt amount used ${money(t.cgAeaUsed)}, taxable gains ${money(t.cgTaxable)}: ${money(t.cgAtLower)} at the lower rate and ${money(t.cgAtHigher)} at the higher rate, losses to carry forward ${money(t.cgLossesCarriedForward)})`);
  out.push(`- Total tax for the year: ${money(t.totalLiability)}. Already paid through PAYE and at source: ${money(t.taxDeducted)}. Payments on account already made: ${money(t.paidOnAccount)}`);
  out.push(`- Balance: ${t.balance > 0.5 ? `${money(t.balance)} still to pay` : t.balance < -0.5 ? `${money(-t.balance)} refund due` : "nothing more to pay"}`);
  if (t.poaRequired) out.push(`- Payments on account for the next year: ${money(t.poaEach)} each. Due in January in total: ${money(t.dueJanuary)}. Due in July: ${money(t.dueJuly)}`);

  y.employments.forEach((e, i) => {
    const ben = e.benCar + e.benFuel + e.benMedical + e.benVouchers + e.benGoods + e.benAccommodation + e.benOther + e.benExpenses;
    const exp = e.expTravel + e.expFixed + e.expProfessional + e.expOther;
    out.push(`- Job ${i + 1}: pay ${money(e.pay)}, tax taken off ${money(e.taxDeducted)}, benefits ${money(ben)} (company car ${money(e.benCar)}, fuel ${money(e.benFuel)}, medical insurance ${money(e.benMedical)}), expenses claimed ${money(exp)}`);
  });
  out.push(`- Pension: paid in personally (net) ${money(y.pensionNetPaid)}, employer and salary sacrifice ${money(y.employerPension)}, unused allowance carried forward ${money(y.pensionCarryForward)}. Gift Aid (net): ${money(y.giftAidNet)}`);

  if (g.count > 0) {
    out.push("", "## Sales of shares and other assets this year");
    out.push(`- ${g.count} sale(s). Proceeds ${money(g.proceeds)}, allowable cost ${money(g.cost)}, gains ${money(g.gains)}, losses ${money(g.losses)}`);
    const byAsset = new Map<string, { n: number; gain: number }>();
    for (const d of g.disposals) { const a = byAsset.get(d.asset) || { n: 0, gain: 0 }; a.n++; a.gain += d.gain; byAsset.set(d.asset, a); }
    const top = Array.from(byAsset.entries()).sort((a, b) => Math.abs(b[1].gain) - Math.abs(a[1].gain)).slice(0, 12);
    for (const [asset, a] of top) out.push(`  - ${asset}: ${a.n} sale(s), net ${a.gain >= 0 ? "gain" : "loss"} ${money(Math.abs(Math.round(a.gain * 100) / 100))}`);
    const warn = g.disposals.filter((d) => d.warning).length;
    if (warn) out.push(`- ${warn} sale(s) have a warning in the app, usually a missing purchase. See the Trades page.`);
  }
  if (ret.needsCgPages) out.push(`- The Capital Gains pages (SA108) are needed because ${ret.cgReasons.join("; ")}.`);
  if (ret.needsForeignPages) out.push("- The Foreign pages (SA106) are needed.");

  try {
    const plan = planSipp(year, y, g);
    out.push("", "## SIPP planner (worked out by the app)");
    out.push(`- Most that can still be paid in with tax relief: ${money(plan.maxGross)} gross, which is ${money(plan.best.net)} from the bank. Limited by: ${plan.limitedBy}. Annual allowance ${money(plan.annualAllowance)}${plan.tapered ? " (tapered)" : ""}.`);
    if (plan.zeroBill) out.push(`- To bring the Self Assessment bill to zero: pay ${money(plan.zeroBill.net)} from the bank (${money(plan.zeroBill.gross)} gross).`);
    else if (t.balance > 0.5) out.push("- No allowed pension payment brings the bill all the way to zero.");
    if (plan.reliefCoversBill) out.push(`- For total tax relief to match the bill: pay ${money(plan.reliefCoversBill.net)} from the bank (${money(plan.reliefCoversBill.gross)} gross).`);
    if (plan.maxGross > 0) out.push(`- At the maximum: bill becomes ${money(plan.best.balance)}, total relief ${money(plan.best.totalRelief)}.`);
  } catch { /* the planner is optional context */ }

  const claims = assessClaims(year, y.claims);
  const said = Object.values(claims.items).filter((c) => c.status === "claim" || c.status === "blocked");
  out.push("", "## Expenses finder");
  out.push(`- Questions answered: ${claims.answered} of ${claims.topics}. Total it found to claim: ${money(claims.total)}`);
  for (const c of said) out.push(`  - ${c.id}: ${c.status === "claim" ? `claim ${money(c.amount)}` : "not allowed"}. ${c.text}`);

  const boxes = ret.entries.filter((e) => e.value !== null && e.kind !== "text" && e.kind !== "date");
  out.push("", "## Boxes with a value to enter (form, page, box, label, what to write)");
  for (const e of boxes.slice(0, 160)) out.push(`- ${e.form} ${e.page} box ${e.box}: ${e.label} = ${e.display}${e.online ? ` (online: ${e.online})` : ""}`);
  return out.join("\n");
}

export function buildSystem(state: AppState, year: TaxYear, page: string, shareFigures: boolean): string {
  const R = RATES[year];
  const C = CLAIM_RATES[year];
  const today = new Date().toISOString().slice(0, 10);
  const lines = [
    "You are the assistant inside Tax Return Desk, an app that helps one person in the UK prepare their own Self Assessment tax return.",
    "",
    "# How to answer",
    "- Make the answer easy to scan. Put the answer in the first line. Use short sentences and plain words.",
    "- Break longer answers into small chunks with short headings (##) and bullet points. One idea per bullet. No tables.",
    "- Keep it brief: usually under 180 words. Offer more detail instead of giving it all at once.",
    "- Use British English and pounds. Put key figures and box numbers in bold.",
    "- When a figure belongs on the return, say where: the form, the page and the box, for example SA100 page TR 3 box 4.",
    "- If steps are needed, number them, one action per step.",
    "",
    "# Rules",
    "- For the person's own numbers, use only the figures listed below. They were worked out by the app. Never invent, guess or re-calculate a different total. If a figure is missing, say so and name the page of the app where they can enter it.",
    "- Use the rates listed below for this tax year. If you are unsure whether a rule applies or has changed, say so plainly and point to GOV.UK.",
    "- You give general guidance, not regulated tax or financial advice. HMRC's own calculation is the final figure. For anything unusual or high-stakes, suggest checking GOV.UK or a qualified accountant, in one short line.",
    "- Never ask for a name, National Insurance number, UTR, date of birth, address, password or bank details. If the person types one, do not repeat it.",
    "- Stay on UK personal tax, this return, pensions and this app. Politely decline anything else.",
    "- You cannot change anything in the app or see the screen. Tell the person what to click instead.",
    "",
    "# The app",
    "- Overview: the balance to pay or refund, and how it adds up.",
    "- Income: pay and tax from the P60, benefits from the P11D (company car, fuel, medical insurance), job expenses, interest, dividends, pension payments, Gift Aid, Child Benefit.",
    "- Expenses: a yes/no finder for job expenses (working from home, mileage, professional fees, uniform, equipment, phone calls).",
    "- Trades: add or import share and crypto trades. The app applies the same-day, 30-day and Section 104 pool rules and treats trading as investing under Capital Gains Tax, not as self-employment.",
    "- SIPP planner: how much to pay into a pension to cut or clear the bill.",
    "- Return boxes: every figure next to its box, with search, PDF and spreadsheet downloads.",
    "- The app covers forms SA100, SA102 (employment), SA106 (foreign), SA108 (capital gains) and SA110 (tax calculation summary). It does not cover self-employment, property income, student loans or Scottish rates.",
    "",
    `# Tax year ${year} (${R.label}), England, Wales and Northern Ireland`,
    `- Today is ${today}. Paper return deadline ${R.filingPaper}. Online return deadline ${R.filingOnline}. Pay by ${R.payBy}. Second payment on account ${R.poa2}.`,
    `- Personal Allowance ${money(R.personalAllowance)}, reduced by £1 for every £2 of adjusted net income above ${money(R.paTaperStart)}.`,
    `- Income tax: ${pct(R.basic)} on the first ${money(R.basicBand)} of taxable income, ${pct(R.higher)} up to ${money(R.higherLimit)} of income, ${pct(R.additional)} above that.`,
    `- Dividends: allowance ${money(R.divAllowance)}, then ${pct(R.divOrdinary)}, ${pct(R.divUpper)} and ${pct(R.divAdditional)}.`,
    `- Savings: starting rate band ${money(R.savingsStartingBand)}; Personal Savings Allowance ${money(R.psaBasic)} (basic rate) or ${money(R.psaHigher)} (higher rate).`,
    `- Capital Gains Tax: annual exempt amount ${money(R.cgtAea)}; ${pct(R.cgtLower)} within the basic rate band and ${pct(R.cgtHigher)} above it.`,
    `- High Income Child Benefit Charge starts at ${money(R.hicbcStart)}: 1% of the benefit for every ${money(R.hicbcStep)} above that.`,
    `- Pensions: annual allowance ${money(R.pensionAA)}, tapered above ${money(R.taperAdjusted)} adjusted income (threshold income ${money(R.taperThreshold)}), minimum ${money(R.taperMinAA)}. Personal payments get 20% relief added by the provider; higher and additional rate relief is claimed on the return. Payments must be made by ${R.yearEnd} to count for this year.`,
    `- Job expenses: working from home ${C.wfhWeekly > 0 ? `£${C.wfhWeekly} a week flat rate, only when the job requires it` : "relief ended on 5 April 2026, so nothing can be claimed for this year"}; own-car mileage ${Math.round(C.mileFirst * 100)}p a mile for the first 10,000 business miles then ${Math.round(C.mileOver * 100)}p; electric company car benefit ${C.carPercentElectric}% of list price.`,
    "",
    `# Where the person is now`,
    `- They are looking at the ${PAGES[page] || "Overview"} page.`,
    "",
  ];
  if (shareFigures) {
    lines.push("# The person's figures", "Their name and reference numbers have been removed on purpose.", "", figuresFor(state, year));
  } else {
    lines.push("# The person's figures", "The person has chosen not to share their figures with you. Give general guidance only. If they want answers about their own numbers, tell them they can switch on \"Include my figures\" in the assistant's Settings, or read the number from the app and type it in.");
  }
  return lines.join("\n");
}

