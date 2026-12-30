// UK income tax + capital gains tax estimate for England, Wales and Northern Ireland.
// Rates checked against GOV.UK (rates and allowances pages) for 2025-26 and 2026-27.
import type { TaxYear, YearData, Employment } from "./model";
import type { YearGains } from "./cgt";

export interface Rates {
  label: string;
  personalAllowance: number;
  paTaperStart: number;
  basicBand: number; // taxable income taxed at basic rate
  higherLimit: number; // taxable income above this is additional rate
  basic: number; higher: number; additional: number;
  divAllowance: number;
  divOrdinary: number; divUpper: number; divAdditional: number;
  savingsStartingBand: number;
  psaBasic: number; psaHigher: number;
  cgtAea: number; cgtLower: number; cgtHigher: number;
  hicbcStart: number; hicbcStep: number;
  pensionAA: number; taperThreshold: number; taperAdjusted: number; taperMinAA: number;
  pensionMinGross: number;
  yearEnd: string; filingOnline: string; filingPaper: string; payBy: string; poa2: string;
}

const common = {
  personalAllowance: 12570, paTaperStart: 100000, basicBand: 37700, higherLimit: 125140,
  basic: 0.2, higher: 0.4, additional: 0.45,
  divAllowance: 500, savingsStartingBand: 5000, psaBasic: 1000, psaHigher: 500,
  cgtAea: 3000, cgtLower: 0.18, cgtHigher: 0.24,
  hicbcStart: 60000, hicbcStep: 200,
  pensionAA: 60000, taperThreshold: 200000, taperAdjusted: 260000, taperMinAA: 10000,
  pensionMinGross: 3600,
};

export const RATES: Record<TaxYear, Rates> = {
  "2025-26": {
    ...common, label: "6 April 2025 to 5 April 2026",
    divOrdinary: 0.0875, divUpper: 0.3375, divAdditional: 0.3935,
    yearEnd: "2026-04-05", filingPaper: "2026-10-31", filingOnline: "2027-01-31", payBy: "2027-01-31", poa2: "2027-07-31",
  },
  "2026-27": {
    ...common, label: "6 April 2026 to 5 April 2027",
    divOrdinary: 0.1075, divUpper: 0.3575, divAdditional: 0.3935,
    yearEnd: "2027-04-05", filingPaper: "2027-10-31", filingOnline: "2028-01-31", payBy: "2028-01-31", poa2: "2028-07-31",
  },
};

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const pos = (n: number) => (n > 0 ? n : 0);
const num = (n: any) => (typeof n === "number" && isFinite(n) ? n : 0);

export const empBenefits = (e: Employment) =>
  num(e.benCar) + num(e.benFuel) + num(e.benMedical) + num(e.benVouchers) + num(e.benGoods) +
  num(e.benAccommodation) + num(e.benOther) + num(e.benExpenses);
export const empExpenses = (e: Employment) =>
  num(e.expTravel) + num(e.expFixed) + num(e.expProfessional) + num(e.expOther);
export const empTaxable = (e: Employment) =>
  pos(num(e.pay) + num(e.tips) + empBenefits(e) - empExpenses(e));

export interface BandLine { label: string; amount: number; rate: number; tax: number; }

export interface TaxResult {
  year: TaxYear;
  employmentIncome: number;
  nonSavings: number; savings: number; dividends: number; totalIncome: number;
  pensionGross: number; giftAidGross: number;
  adjustedNetIncome: number;
  personalAllowance: number;
  taxableIncome: number;
  basicLimit: number; higherLimit: number;
  lines: BandLine[];
  incomeTax: number;
  foreignTaxCredit: number;
  hicbc: number; hicbcPercent: number;
  // capital gains
  cgGains: number; cgLosses: number; cgNet: number;
  cgLossesBfUsed: number; cgAeaUsed: number; cgTaxable: number;
  cgAtLower: number; cgAtHigher: number; cgt: number;
  cgLossesCarriedForward: number;
  // totals
  totalLiability: number;
  taxDeducted: number; payeDeducted: number;
  paidOnAccount: number;
  balance: number; // positive = owe, negative = refund
  poaRequired: boolean; poaEach: number;
  dueJanuary: number; dueJuly: number;
  marginalBand: "none" | "basic" | "higher" | "additional";
}

interface Opts { extraPensionGross?: number; skipForeignCredit?: boolean; withoutForeignDividends?: boolean; }

export function computeTax(year: TaxYear, y: YearData, gains: YearGains | null, opts: Opts = {}): TaxResult {
  const R = RATES[year];
  const employmentIncome = y.employments.reduce((s, e) => s + empTaxable(e), 0);
  const nonSavings = employmentIncome + pos(num(y.otherIncome) - num(y.otherExpenses));
  const taxedInterestGross = num(y.interestTaxedNet) / 0.8;
  const savings = num(y.interestUk) + taxedInterestGross + num(y.interestForeign);
  const foreignDiv = opts.withoutForeignDividends ? 0 : num(y.dividendsForeign);
  const dividends = num(y.dividendsUk) + num(y.dividendsOther) + foreignDiv;
  const totalIncome = nonSavings + savings + dividends;

  const pensionGross = num(y.pensionNetPaid) / 0.8 + num(opts.extraPensionGross);
  const giftAidGross = num(y.giftAidNet) * 1.25;
  const adjustedNetIncome = pos(totalIncome - pensionGross - giftAidGross);
  const personalAllowance = pos(R.personalAllowance - pos(Math.floor((adjustedNetIncome - R.paTaperStart) / 2)));

  // Allowance goes against non-savings income first, then savings, then dividends.
  let pa = personalAllowance;
  const tNS = pos(nonSavings - pa); pa = pos(pa - nonSavings);
  const tSav = pos(savings - pa); pa = pos(pa - savings);
  const tDiv = pos(dividends - pa);
  const taxableIncome = tNS + tSav + tDiv;

  const basicLimit = R.basicBand + pensionGross + giftAidGross;
  const higherLimit = R.higherLimit + pensionGross + giftAidGross;

  const lines: BandLine[] = [];
  let used = 0; // taxable income already placed into the bands
  let incomeTax = 0;
  const place = (amount: number, rates: [number, number, number], name: string) => {
    let left = amount;
    const limits = [basicLimit, higherLimit, Infinity];
    const names = ["basic rate", "higher rate", "additional rate"];
    for (let i = 0; i < 3 && left > 0.005; i++) {
      const room = pos(limits[i] - used);
      const take = Math.min(room, left);
      if (take > 0.005) {
        const tax = take * rates[i];
        lines.push({ label: `${name} at ${names[i]}`, amount: take, rate: rates[i], tax });
        incomeTax += tax; used += take; left -= take;
      }
    }
  };
  const placeNil = (amount: number, label: string) => {
    if (amount > 0.005) { lines.push({ label, amount, rate: 0, tax: 0 }); used += amount; }
  };

  place(tNS, [R.basic, R.higher, R.additional], "Pay and other income");

  // Savings: starting rate band, then personal savings allowance, then normal rates.
  const startingBand = pos(R.savingsStartingBand - tNS);
  const inStarting = Math.min(tSav, startingBand);
  placeNil(inStarting, "Interest in the £5,000 starting rate band");
  const psa = taxableIncome > higherLimit ? 0 : taxableIncome > basicLimit ? R.psaHigher : R.psaBasic;
  const inPsa = Math.min(tSav - inStarting, psa);
  placeNil(inPsa, `Interest covered by savings allowance (£${psa})`);
  place(tSav - inStarting - inPsa, [R.basic, R.higher, R.additional], "Interest");

  const inDivAllowance = Math.min(tDiv, R.divAllowance);
  placeNil(inDivAllowance, "Dividends covered by £500 dividend allowance");
  place(tDiv - inDivAllowance, [R.divOrdinary, R.divUpper, R.divAdditional], "Dividends");

  // Foreign tax credit relief: the lower of foreign tax paid and UK tax on that income.
  let foreignTaxCredit = 0;
  if (!opts.skipForeignCredit && !opts.withoutForeignDividends && num(y.dividendsForeign) > 0 && num(y.dividendsForeignTax) > 0) {
    const without = computeTax(year, y, null, { ...opts, withoutForeignDividends: true, skipForeignCredit: true });
    const ukTaxOnForeign = pos(incomeTax - without.incomeTax);
    foreignTaxCredit = Math.min(num(y.dividendsForeignTax), ukTaxOnForeign);
  }

  // High Income Child Benefit Charge
  let hicbcPercent = 0;
  if (num(y.childBenefit) > 0 && adjustedNetIncome > R.hicbcStart)
    hicbcPercent = Math.min(100, Math.floor((adjustedNetIncome - R.hicbcStart) / R.hicbcStep));
  const hicbc = Math.floor((num(y.childBenefit) * hicbcPercent) / 100);

  // Capital gains
  const cgGains = gains ? gains.gains : 0;
  const cgLosses = gains ? gains.losses : 0;
  const cgNet = cgGains - cgLosses;
  const bf = num(y.lossesBroughtForward);
  let cgLossesBfUsed = 0, cgAeaUsed = 0, cgTaxable = 0, cgLossesCarriedForward = bf;
  if (cgNet > 0) {
    cgAeaUsed = Math.min(cgNet, R.cgtAea);
    cgLossesBfUsed = Math.min(bf, pos(cgNet - R.cgtAea));
    cgTaxable = pos(cgNet - R.cgtAea - cgLossesBfUsed);
    cgLossesCarriedForward = bf - cgLossesBfUsed;
  } else {
    cgLossesCarriedForward = bf - cgNet;
  }
  const unusedBasic = pos(basicLimit - taxableIncome);
  const cgAtLower = Math.min(cgTaxable, unusedBasic);
  const cgAtHigher = cgTaxable - cgAtLower;
  const cgt = cgAtLower * R.cgtLower + cgAtHigher * R.cgtHigher;

  const payeDeducted = y.employments.reduce((s, e) => s + num(e.taxDeducted), 0);
  const taxDeducted = payeDeducted + num(y.otherTax) + taxedInterestGross * 0.2;
  const incomeTaxNet = pos(incomeTax - foreignTaxCredit);
  const totalLiability = incomeTaxNet + hicbc + cgt;
  const paidOnAccount = num(y.paidOnAccount);
  const balance = totalLiability - taxDeducted - paidOnAccount;

  // Payments on account for the following year (CGT is never included).
  const relevant = incomeTaxNet + hicbc - taxDeducted;
  const poaRequired = relevant >= 1000 && relevant >= 0.2 * (incomeTaxNet + hicbc);
  const poaEach = poaRequired ? relevant / 2 : 0;

  const marginalBand = taxableIncome <= 0 ? "none" : taxableIncome > higherLimit ? "additional" : taxableIncome > basicLimit ? "higher" : "basic";

  return {
    year, employmentIncome, nonSavings, savings, dividends, totalIncome,
    pensionGross, giftAidGross, adjustedNetIncome, personalAllowance, taxableIncome,
    basicLimit, higherLimit, lines, incomeTax: r2(incomeTax), foreignTaxCredit: r2(foreignTaxCredit),
    hicbc, hicbcPercent,
    cgGains, cgLosses, cgNet, cgLossesBfUsed, cgAeaUsed, cgTaxable, cgAtLower, cgAtHigher, cgt: r2(cgt),
    cgLossesCarriedForward,
    totalLiability: r2(totalLiability), taxDeducted: r2(taxDeducted), payeDeducted: r2(payeDeducted),
    paidOnAccount, balance: r2(balance), poaRequired, poaEach: r2(poaEach),
    dueJanuary: r2(balance + poaEach), dueJuly: r2(poaEach), marginalBand,
  };
}

// ---------- SIPP planner ----------

export interface SippPoint {
  gross: number; net: number; basicRelief: number;
  balance: number; // Self Assessment bill after this contribution
  saSaving: number; // reduction in the SA bill
  totalRelief: number; // basicRelief + saSaving
  netCost: number; // net paid in minus SA saving
}
export interface SippPlan {
  baseline: TaxResult;
  relevantEarnings: number;
  existingGross: number;
  annualAllowance: number;
  tapered: boolean;
  allowanceRemaining: number; // incl. carry forward, before extra contribution
  earningsRoom: number;
  maxGross: number;
  limitedBy: "earnings" | "allowance" | "none";
  curve: SippPoint[];
  zeroBill: SippPoint | null; // smallest contribution that takes the SA bill to zero
  reliefCoversBill: SippPoint | null; // smallest contribution where total relief >= bill
  best: SippPoint; // point at maxGross
  at: (gross: number) => SippPoint;
}

export function annualAllowanceFor(year: TaxYear, y: YearData, totalIncome: number, memberGross: number): { aa: number; tapered: boolean } {
  const R = RATES[year];
  const threshold = totalIncome - memberGross;
  const adjusted = totalIncome + num(y.employerPension);
  if (threshold > R.taperThreshold && adjusted > R.taperAdjusted) {
    return { aa: Math.max(R.taperMinAA, R.pensionAA - Math.floor((adjusted - R.taperAdjusted) / 2)), tapered: true };
  }
  return { aa: R.pensionAA, tapered: false };
}

export function planSipp(year: TaxYear, y: YearData, gains: YearGains | null): SippPlan {
  const R = RATES[year];
  const baseline = computeTax(year, y, gains);
  const existingGross = num(y.pensionNetPaid) / 0.8;
  const relevantEarnings = baseline.employmentIncome;
  const earningsRoom = pos(Math.max(R.pensionMinGross, relevantEarnings) - existingGross);
  const { aa, tapered } = annualAllowanceFor(year, y, baseline.totalIncome, existingGross);
  const allowanceRemaining = pos(aa + num(y.pensionCarryForward) - num(y.employerPension) - existingGross);
  const maxGross = Math.floor(Math.min(earningsRoom, allowanceRemaining));
  const limitedBy = maxGross <= 0 ? "none" : earningsRoom <= allowanceRemaining ? "earnings" : "allowance";

  const at = (gross: number): SippPoint => {
    const g = Math.max(0, gross);
    const t = computeTax(year, y, gains, { extraPensionGross: g });
    const saSaving = r2(baseline.balance - t.balance);
    return {
      gross: r2(g), net: r2(g * 0.8), basicRelief: r2(g * 0.2), balance: t.balance,
      saSaving, totalRelief: r2(g * 0.2 + saSaving), netCost: r2(g * 0.8 - saSaving),
    };
  };

  const steps = 60;
  const curve: SippPoint[] = [];
  for (let i = 0; i <= steps; i++) curve.push(at((maxGross * i) / steps));

  const solve = (ok: (p: SippPoint) => boolean): SippPoint | null => {
    if (maxGross <= 0 || !ok(at(maxGross))) return null;
    let lo = 0, hi = maxGross;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (ok(at(mid))) hi = mid; else lo = mid;
    }
    return at(hi);
  };
  const owes = baseline.balance > 0.5;
  const zeroBill = owes ? solve((p) => p.balance <= 0.5) : null;
  const reliefCoversBill = owes ? solve((p) => p.totalRelief >= baseline.balance - 0.5) : null;
  return {
    baseline, relevantEarnings, existingGross, annualAllowance: aa, tapered, allowanceRemaining,
    earningsRoom, maxGross, limitedBy, curve, zeroBill, reliefCoversBill, best: at(maxGross), at,
  };
}

export const gbp = (n: number, dp = 2) =>
  (n < 0 ? "-" : "") + "£" + Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: dp, maximumFractionDigits: dp });
export const gbp0 = (n: number) => gbp(Math.round(n), 0);
