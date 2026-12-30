// Data model shared by client and server. All money is GBP unless stated.
import { emptyClaims, type ClaimAnswers } from "./claims";

export type TaxYear = "2025-26" | "2026-27";
export const TAX_YEARS: TaxYear[] = ["2025-26", "2026-27"];

export type AssetCategory = "listed" | "unlisted" | "crypto" | "other";

export interface Trade {
  id: string;
  date: string; // YYYY-MM-DD
  asset: string;
  category: AssetCategory;
  side: "buy" | "sell";
  quantity: number;
  price: number; // per unit, in `currency`
  fees: number; // in `currency`
  currency: string; // e.g. GBP, USD
  fxRate: number; // units of `currency` per £1 (1 for GBP)
  note?: string;
}

export interface Employment {
  id: string;
  employer: string;
  payeRef: string;
  pay: number;
  taxDeducted: number;
  tips: number;
  director: boolean;
  benCar: number;
  benFuel: number;
  benMedical: number;
  benVouchers: number;
  benGoods: number;
  benAccommodation: number;
  benOther: number;
  benExpenses: number;
  expTravel: number;
  expFixed: number;
  expProfessional: number;
  expOther: number;
}

export interface YearData {
  employments: Employment[];
  interestUk: number; // untaxed UK interest (gross)
  interestTaxedNet: number; // UK interest already taxed (net received)
  interestForeign: number;
  dividendsUk: number;
  dividendsOther: number; // unit trusts, OEICs, investment trusts
  dividendsForeign: number; // gross, before foreign tax
  dividendsForeignTax: number;
  foreignCountry: string; // 3 letter HMRC code, e.g. USA
  otherIncome: number;
  otherExpenses: number;
  otherTax: number;
  otherDescription: string;
  pensionNetPaid: number; // paid from your bank into SIPP / personal pension (relief at source)
  pensionOneOffNet: number; // part of the above that is one-off
  employerPension: number; // employer + salary sacrifice contributions (for annual allowance only)
  pensionCarryForward: number; // unused annual allowance from previous 3 years
  giftAidNet: number;
  giftAidOneOff: number;
  childBenefit: number;
  childCount: number;
  lossesBroughtForward: number;
  paidOnAccount: number; // payments on account already made for this year
  claims: ClaimAnswers; // answers given in the expenses finder
}

export interface Profile {
  name: string;
  utr: string;
  nino: string;
  dob: string; // YYYY-MM-DD
}

export interface AppState {
  version: 1;
  profile: Profile;
  years: Record<TaxYear, YearData>;
  trades: Trade[];
}

export const uid = () =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function emptyEmployment(): Employment {
  return {
    id: uid(), employer: "", payeRef: "", pay: 0, taxDeducted: 0, tips: 0, director: false,
    benCar: 0, benFuel: 0, benMedical: 0, benVouchers: 0, benGoods: 0, benAccommodation: 0,
    benOther: 0, benExpenses: 0, expTravel: 0, expFixed: 0, expProfessional: 0, expOther: 0,
  };
}

export function emptyYear(): YearData {
  return {
    employments: [], interestUk: 0, interestTaxedNet: 0, interestForeign: 0,
    dividendsUk: 0, dividendsOther: 0, dividendsForeign: 0, dividendsForeignTax: 0,
    foreignCountry: "USA", otherIncome: 0, otherExpenses: 0, otherTax: 0, otherDescription: "",
    pensionNetPaid: 0, pensionOneOffNet: 0, employerPension: 0, pensionCarryForward: 0,
    giftAidNet: 0, giftAidOneOff: 0, childBenefit: 0, childCount: 0,
    lossesBroughtForward: 0, paidOnAccount: 0, claims: emptyClaims(),
  };
}

export function emptyState(): AppState {
  return {
    version: 1,
    profile: { name: "", utr: "", nino: "", dob: "" },
    years: { "2025-26": emptyYear(), "2026-27": emptyYear() },
    trades: [],
  };
}

/** Fill in anything missing so older or partial saves still load. */
export function normaliseState(raw: any): AppState {
  const base = emptyState();
  if (!raw || typeof raw !== "object") return base;
  const out: AppState = {
    version: 1,
    profile: { ...base.profile, ...(raw.profile || {}) },
    years: { ...base.years },
    trades: Array.isArray(raw.trades) ? raw.trades : [],
  };
  for (const y of TAX_YEARS) {
    const src = raw.years?.[y] || {};
    out.years[y] = { ...emptyYear(), ...src };
    out.years[y].claims = { ...emptyClaims(), ...(src.claims && typeof src.claims === "object" ? src.claims : {}) };
    out.years[y].employments = Array.isArray(src.employments)
      ? src.employments.map((e: any) => ({ ...emptyEmployment(), ...e }))
      : [];
  }
  return out;
}

export const EXAMPLE_NAME = "Alex Example";

export function exampleState(): AppState {
  const s = emptyState();
  s.profile = { name: EXAMPLE_NAME, utr: "1234567890", nino: "QQ123456C", dob: "1980-01-01" };
  const emp = { ...emptyEmployment(), employer: "Example Employer Ltd", payeRef: "123/AB45678", pay: 92000, taxDeducted: 24232, benMedical: 1150, benCar: 3400 };
  s.years["2025-26"] = {
    ...emptyYear(), employments: [emp], interestUk: 1840, dividendsUk: 620,
    dividendsForeign: 1480, dividendsForeignTax: 222, foreignCountry: "USA",
    pensionNetPaid: 2400, employerPension: 9200, giftAidNet: 240,
  };
  s.years["2026-27"] = {
    ...emptyYear(), employments: [{ ...emp, id: uid(), pay: 96000, taxDeducted: 25832 }],
    interestUk: 1900, dividendsUk: 700, dividendsForeign: 1600, dividendsForeignTax: 240,
    foreignCountry: "USA", employerPension: 9600,
  };
  const t = (date: string, asset: string, side: "buy" | "sell", quantity: number, price: number, fees: number, currency = "GBP", fxRate = 1, category: AssetCategory = "listed"): Trade =>
    ({ id: uid(), date, asset, category, side, quantity, price, fees, currency, fxRate });
  s.trades = [
    t("2023-06-12", "EBAY", "buy", 300, 50.1, 0, "USD", 1.258),
    t("2024-09-15", "EBAY", "buy", 150, 49.8, 0, "USD", 1.312),
    t("2025-07-21", "EBAY", "sell", 250, 68.4, 12, "USD", 1.349),
    t("2024-02-05", "VWRL", "buy", 400, 92.4, 9.95),
    t("2025-11-03", "VWRL", "sell", 150, 121.3, 9.95),
    t("2025-11-20", "VWRL", "buy", 50, 118.9, 9.95),
    t("2025-03-10", "TSCO", "buy", 2000, 3.62, 9.95),
    t("2026-01-14", "TSCO", "sell", 2000, 3.18, 9.95),
    t("2024-11-02", "BTC", "buy", 0.4, 54200, 35, "GBP", 1, "crypto"),
    t("2025-12-09", "BTC", "sell", 0.15, 71800, 22, "GBP", 1, "crypto"),
    t("2026-06-18", "EBAY", "sell", 120, 74.2, 12, "USD", 1.34),
    t("2026-09-22", "VWRL", "sell", 120, 128.6, 9.95),
  ];
  return s;
}
