// Expenses finder: what an employee can claim on the Employment pages (SA102 boxes 17 to 20).
// Rules follow GOV.UK "Claim tax relief for your job expenses" and the SA102 notes for 2025-26.
import type { TaxYear } from "./model";

export type YN = "" | "yes" | "no";

export interface ClaimAnswers {
  wfh: YN; wfhRequired: YN; wfhWeeks: number; wfhExact: number; wfhEmployerPaid: number;
  ownCar: YN; ownCarMiles: number; ownCarPaid: number;
  companyCar: YN; companyCarCost: number; companyCarPaid: number;
  travel: YN; travelCost: number;
  fees: YN; feesAmount: number;
  uniform: YN; uniformRate: number;
  equipment: YN; equipmentAmount: number;
  calls: YN; callsAmount: number;
  sideIncome: YN;
}

export const emptyClaims = (): ClaimAnswers => ({
  wfh: "", wfhRequired: "", wfhWeeks: 0, wfhExact: 0, wfhEmployerPaid: 0,
  ownCar: "", ownCarMiles: 0, ownCarPaid: 0,
  companyCar: "", companyCarCost: 0, companyCarPaid: 0,
  travel: "", travelCost: 0,
  fees: "", feesAmount: 0,
  uniform: "", uniformRate: 60,
  equipment: "", equipmentAmount: 0,
  calls: "", callsAmount: 0,
  sideIncome: "",
});

export const CLAIM_RATES: Record<TaxYear, { wfhWeekly: number; mileFirst: number; mileOver: number; carPercentElectric: number }> = {
  "2025-26": { wfhWeekly: 6, mileFirst: 0.45, mileOver: 0.25, carPercentElectric: 3 },
  "2026-27": { wfhWeekly: 0, mileFirst: 0.55, mileOver: 0.25, carPercentElectric: 4 },
};

export const SOURCES = {
  overview: { label: "GOV.UK: tax relief for job expenses", url: "https://www.gov.uk/tax-relief-for-employees" },
  wfh: { label: "GOV.UK: working from home", url: "https://www.gov.uk/tax-relief-for-employees/working-at-home" },
  wfhEnd: { label: "GOV.UK: homeworking relief removed from April 2026", url: "https://www.gov.uk/government/publications/income-tax-removal-of-the-tax-relief-for-additional-homeworking-expenses/removal-of-tax-relief-on-non-reimbursed-homeworking-expenses" },
  vehicles: { label: "GOV.UK: vehicles you use for work", url: "https://www.gov.uk/tax-relief-for-employees/vehicles-you-use-for-work" },
  mileage: { label: "GOV.UK: approved mileage rates", url: "https://www.gov.uk/government/publications/rates-and-allowances-travel-mileage-and-fuel-allowances/travel-mileage-and-fuel-rates-and-allowances" },
  travel: { label: "GOV.UK: travel and overnight expenses", url: "https://www.gov.uk/tax-relief-for-employees/travel-and-overnight-expenses" },
  fees: { label: "GOV.UK: professional fees and subscriptions", url: "https://www.gov.uk/tax-relief-for-employees/professional-fees-and-subscriptions" },
  list3: { label: "HMRC list of approved professional bodies", url: "https://www.gov.uk/government/publications/professional-bodies-approved-for-tax-relief-list-3" },
  uniform: { label: "GOV.UK: uniforms, work clothing and tools", url: "https://www.gov.uk/tax-relief-for-employees/uniforms-work-clothing-and-tools" },
  flatRate: { label: "GOV.UK: flat rate expenses by job", url: "https://www.gov.uk/guidance/job-expenses-for-uniforms-work-clothing-and-tools" },
  equipment: { label: "GOV.UK: buying other equipment", url: "https://www.gov.uk/tax-relief-for-employees/buying-other-equipment" },
  training: { label: "HMRC manual EIM32535: training costs", url: "https://www.gov.uk/hmrc-internal-manuals/employment-income-manual/eim32535" },
  shares: { label: "GOV.UK: costs you can deduct when you sell shares", url: "https://www.gov.uk/tax-sell-shares/work-out-your-gain" },
  cgCosts: { label: "HMRC manual CG15250: incidental costs", url: "https://www.gov.uk/hmrc-internal-manuals/capital-gains-manual/cg15250" },
  notTrade: { label: "HMRC manual BIM56860: share dealing by individuals", url: "https://www.gov.uk/hmrc-internal-manuals/business-income-manual/bim56860" },
  crypto: { label: "HMRC manual CRYPTO20250: what is trading", url: "https://www.gov.uk/hmrc-internal-manuals/cryptoassets-manual/crypto20250" },
  selfEmployed: { label: "GOV.UK: expenses if you're self-employed", url: "https://www.gov.uk/expenses-if-youre-self-employed" },
  simplified: { label: "GOV.UK: simplified expenses, working from home", url: "https://www.gov.uk/simpler-income-tax-simplified-expenses/working-from-home" },
  carPercent: { label: "GOV.UK: company car percentages", url: "https://www.gov.uk/guidance/company-car-benefit-the-appropriate-percentage-480-appendix-2" },
} as const;
export type Source = { label: string; url: string };

export type ExpenseField = "expTravel" | "expFixed" | "expProfessional" | "expOther";
export const FIELD_BOX: Record<ExpenseField, { box: string; label: string }> = {
  expTravel: { box: "17", label: "Business travel" },
  expFixed: { box: "18", label: "Fixed deductions" },
  expProfessional: { box: "19", label: "Professional fees" },
  expOther: { box: "20", label: "Other expenses" },
};

export type TopicId = "wfh" | "ownCar" | "companyCar" | "travel" | "fees" | "uniform" | "equipment" | "calls";
export type ClaimStatus = "open" | "claim" | "blocked" | "none";

export interface ClaimItem {
  id: TopicId;
  status: ClaimStatus;
  amount: number;
  field: ExpenseField;
  text: string; // plain-English verdict
  working?: string; // the sum behind the amount
  keep?: string; // evidence to keep
}

export interface ClaimResult {
  items: Record<TopicId, ClaimItem>;
  totals: Record<ExpenseField, number>;
  checked: Record<ExpenseField, boolean>; // true once every topic feeding this box is answered
  total: number;
  answered: number;
  topics: number;
}

const n = (v: unknown) => (typeof v === "number" && isFinite(v) && v > 0 ? v : 0);
const money = (v: number) => "£" + (Math.round(v * 100) / 100).toLocaleString("en-GB", { minimumFractionDigits: Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 });
const r2 = (v: number) => Math.round(v * 100) / 100;

export function assessClaims(year: TaxYear, a: ClaimAnswers): ClaimResult {
  const rates = CLAIM_RATES[year];
  const items = {} as Record<TopicId, ClaimItem>;
  const set = (id: TopicId, field: ExpenseField, status: ClaimStatus, amount: number, text: string, extra: Partial<ClaimItem> = {}) => {
    items[id] = { id, field, status, amount: status === "claim" ? r2(amount) : 0, text, ...extra };
  };

  // Working from home (box 20)
  if (a.wfh === "") set("wfh", "expOther", "open", 0, "");
  else if (a.wfh === "no") set("wfh", "expOther", "none", 0, "Nothing to claim here.");
  else if (rates.wfhWeekly === 0) set("wfh", "expOther", "blocked", 0, "This relief ended on 5 April 2026, so there is nothing to claim for 2026-27. Your employer can still pay you up to £6 a week tax-free. It is worth asking.");
  else if (a.wfhRequired === "") set("wfh", "expOther", "open", 0, "");
  else if (a.wfhRequired === "no") set("wfh", "expOther", "blocked", 0, "HMRC only allows this when you have to work from home. Choosing to, or a contract that lets you, does not count.");
  else {
    const weeks = Math.min(52, Math.round(n(a.wfhWeeks)));
    const flat = rates.wfhWeekly * weeks;
    const gross = Math.max(flat, n(a.wfhExact));
    const net = gross - n(a.wfhEmployerPaid);
    if (gross === 0) set("wfh", "expOther", "open", 0, "Enter how many weeks you worked from home.");
    else if (net <= 0) set("wfh", "expOther", "blocked", 0, "Your employer’s allowance already covers it, so there is nothing left to claim.");
    else set("wfh", "expOther", "claim", net, n(a.wfhExact) > flat ? "You can claim your exact extra costs." : "You can claim the £6 a week flat rate.", {
      working: (n(a.wfhExact) > flat ? `${money(n(a.wfhExact))} exact extra costs` : `£${rates.wfhWeekly} × ${weeks} weeks = ${money(flat)}`) + (n(a.wfhEmployerPaid) > 0 ? `, less ${money(n(a.wfhEmployerPaid))} from your employer` : ""),
      keep: n(a.wfhExact) > flat ? "Keep the bills, and proof that you have to work from home." : "Keep proof that you have to work from home, such as your contract.",
    });
  }

  // Own car (box 17)
  if (a.ownCar === "") set("ownCar", "expTravel", "open", 0, "");
  else if (a.ownCar === "no") set("ownCar", "expTravel", "none", 0, "Nothing to claim here.");
  else {
    const miles = n(a.ownCarMiles);
    const allowed = Math.min(miles, 10000) * rates.mileFirst + Math.max(0, miles - 10000) * rates.mileOver;
    const net = allowed - n(a.ownCarPaid);
    if (miles === 0) set("ownCar", "expTravel", "open", 0, "Enter your business miles for the year.");
    else if (net <= 0) set("ownCar", "expTravel", "blocked", 0, net < 0 ? `Your employer paid ${money(-net)} more than HMRC’s rate. Nothing to claim, and the extra is taxable. It should be on your P11D.` : "Your employer paid HMRC’s full rate, so there is nothing left to claim.");
    else set("ownCar", "expTravel", "claim", net, "You can claim the gap between HMRC’s mileage rate and what your employer paid.", {
      working: `${miles.toLocaleString("en-GB")} miles at ${Math.round(rates.mileFirst * 100)}p${miles > 10000 ? ` (25p over 10,000)` : ""} = ${money(allowed)}` + (n(a.ownCarPaid) > 0 ? `, less ${money(n(a.ownCarPaid))} paid by your employer` : ""),
      keep: "Keep a mileage log: date, where you went, why, and the miles.",
    });
  }

  // Company car (box 17)
  if (a.companyCar === "") set("companyCar", "expTravel", "open", 0, "");
  else if (a.companyCar === "no") set("companyCar", "expTravel", "none", 0, "Nothing to claim here.");
  else {
    const net = n(a.companyCarCost) - n(a.companyCarPaid);
    if (n(a.companyCarCost) === 0) set("companyCar", "expTravel", "open", 0, "Enter what the fuel or electricity for business trips cost you.");
    else if (net <= 0) set("companyCar", "expTravel", "blocked", 0, "Your employer paid it all back, so there is nothing left to claim.");
    else set("companyCar", "expTravel", "claim", net, "You can claim fuel or electricity for business trips that was not paid back.", {
      working: `${money(n(a.companyCarCost))} cost` + (n(a.companyCarPaid) > 0 ? `, less ${money(n(a.companyCarPaid))} paid back` : ""),
      keep: "Keep a mileage log and charging or fuel receipts. Commuting does not count.",
    });
  }

  const simple = (id: TopicId, field: ExpenseField, yn: YN, amount: number, ok: string, ask: string, keep: string) => {
    if (yn === "") set(id, field, "open", 0, "");
    else if (yn === "no") set(id, field, "none", 0, "Nothing to claim here.");
    else if (amount === 0) set(id, field, "open", 0, ask);
    else set(id, field, "claim", amount, ok, { keep });
  };
  simple("travel", "expTravel", a.travel, n(a.travelCost), "You can claim work travel costs that were not paid back.", "Enter what you paid and did not get back.", "Keep receipts that show the date and place.");
  simple("fees", "expProfessional", a.fees, n(a.feesAmount), "You can claim fees and subscriptions you pay yourself.", "Enter what you paid in the year.", "Check the body is on HMRC’s approved list, and keep the receipt.");
  simple("uniform", "expFixed", a.uniform, n(a.uniformRate), "You can claim a flat rate for washing a uniform or protective clothing.", "Enter the flat rate for your job. It is £60 if your job is not listed.", "No receipts needed for the flat rate.");
  simple("equipment", "expOther", a.equipment, n(a.equipmentAmount), "You can claim equipment you had to buy and use only for work.", "Enter what you paid and did not get back.", "Keep receipts. It must be needed for the job, with no real private use.");
  simple("calls", "expTravel", a.calls, n(a.callsAmount), "You can claim the cost of the work calls themselves.", "Enter the cost of the work calls only.", "Keep itemised bills. Line rental and broadband do not count.");

  const fields: ExpenseField[] = ["expTravel", "expFixed", "expProfessional", "expOther"];
  const totals = Object.fromEntries(fields.map((f) => [f, 0])) as Record<ExpenseField, number>;
  const checked = Object.fromEntries(fields.map((f) => [f, true])) as Record<ExpenseField, boolean>;
  let answered = 0;
  const list = Object.values(items);
  for (const it of list) {
    totals[it.field] = r2(totals[it.field] + it.amount);
    if (it.status === "open") checked[it.field] = false; else answered++;
  }
  return { items, totals, checked, total: r2(fields.reduce((s, f) => s + totals[f], 0)), answered, topics: list.length };
}
