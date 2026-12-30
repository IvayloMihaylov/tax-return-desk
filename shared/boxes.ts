// Maps every figure to its box on the HMRC paper return for 2025-26
// (SA100, SA102, SA106, SA108 and SA110, form version 12/25).
import type { AppState, TaxYear, Employment } from "./model";
import { computeCgt, summariseYear, type YearGains } from "./cgt";
import { computeTax, empTaxable, type TaxResult } from "./tax";

export type BoxKind = "money" | "count" | "text" | "x" | "date";

export interface BoxEntry {
  id: string;
  form: "SA100" | "SA102" | "SA106" | "SA108" | "SA110";
  formTitle: string;
  page: string; // e.g. "TR 3"
  section: string;
  box: string;
  label: string;
  kind: BoxKind;
  value: number | string | null; // null = nothing to enter
  display: string; // what to write in the box
  note?: string;
  online?: string; // where this lives in the online return
  from: string; // which part of this app the figure comes from
  pdfKey?: string; // key into the PDF coordinate map
  keywords?: string;
}

const down = (n: number) => Math.floor(n + 1e-6); // income and gains: round down
const up = (n: number) => Math.ceil(n - 1e-6); // expenses, tax paid, costs: round up
const moneyText = (n: number) => "£" + n.toLocaleString("en-GB");

export interface ReturnData {
  year: TaxYear;
  entries: BoxEntry[];
  tax: TaxResult;
  gains: YearGains;
  needsCgPages: boolean;
  needsForeignPages: boolean;
  cgReasons: string[];
}

export function buildReturn(state: AppState, year: TaxYear): ReturnData {
  const y = state.years[year];
  const cg = computeCgt(state.trades);
  const gains = summariseYear(cg, year);
  const tax = computeTax(year, y, gains);
  const entries: BoxEntry[] = [];
  const endYear = Number(year.slice(0, 4)) + 1;

  const add = (e: Omit<BoxEntry, "id" | "display" | "formTitle"> & { display?: string }) => {
    const titles = {
      SA100: "Main tax return", SA102: "Employment", SA106: "Foreign",
      SA108: "Capital Gains Tax summary", SA110: "Tax calculation summary",
    } as const;
    let display = e.display ?? "";
    if (!e.display) {
      if (e.value === null || e.value === "" || (e.kind === "money" && e.value === 0) || (e.kind === "count" && e.value === 0)) display = "Leave blank";
      else if (e.kind === "money") display = moneyText(e.value as number);
      else display = String(e.value);
    }
    const blank = display === "Leave blank";
    entries.push({ ...e, value: blank ? null : e.value, display, formTitle: titles[e.form], id: `${e.form}-${e.page}-${e.box}-${entries.length}` });
  };
  const money = (form: BoxEntry["form"], page: string, section: string, box: string, label: string, value: number, from: string, extra: Partial<BoxEntry> = {}) =>
    add({ form, page, section, box, label, kind: "money", value, from, ...extra });

  // ---------------- SA100 ----------------
  const p = state.profile;
  const S = "SA100";
  add({ form: S, page: "TR 1", section: "Front of the form", box: "UTR", label: "Unique Taxpayer Reference", kind: "text", value: p.utr || null, from: "Income → Your details", pdfKey: "TR1.utr", keywords: "utr reference ten digit" });
  add({ form: S, page: "TR 1", section: "Front of the form", box: "NINO", label: "National Insurance number", kind: "text", value: p.nino || null, from: "Income → Your details", pdfKey: "TR1.nino", keywords: "ni number national insurance" });
  add({ form: S, page: "TR 1", section: "Your personal details", box: "1", label: "Your date of birth", kind: "date", value: p.dob ? p.dob.split("-").reverse().join(" ") : null, from: "Income → Your details", pdfKey: "TR1.1", keywords: "dob birthday" });

  const hasEmp = y.employments.length > 0;
  const needsCgPages = gains.count > 0 && (gains.proceeds > 50000 || gains.gains > 3000 || gains.losses > 0 || y.lossesBroughtForward > 0);
  const cgReasons: string[] = [];
  if (gains.proceeds > 50000) cgReasons.push(`you sold assets worth more than £50,000 (${moneyText(down(gains.proceeds))})`);
  if (gains.gains > 3000) cgReasons.push(`your gains before losses were more than £3,000 (${moneyText(down(gains.gains))})`);
  if (gains.losses > 0) cgReasons.push("you have a loss to claim");
  const totalDiv = y.dividendsUk + y.dividendsOther + y.dividendsForeign;
  const hasForeignDiv = y.dividendsForeign > 0;
  const needsForeignPages = (hasForeignDiv && (y.dividendsForeign > 500 || totalDiv > 500)) || y.interestForeign > 2000;

  const q = "What makes up your tax return";
  add({ form: S, page: "TR 2", section: q, box: "1", label: "Employment – were you an employee or director?", kind: "x", value: hasEmp ? "Yes" : "No", display: hasEmp ? `X in Yes · Number: ${y.employments.length}` : "X in No", from: "Income → Employment", pdfKey: hasEmp ? "TR2.Q1.yes" : "TR2.Q1.no", online: "Tailor your return → Employment", keywords: "employee director supplementary pages" });
  add({ form: S, page: "TR 2", section: q, box: "5", label: "Foreign – do you need the ‘Foreign’ pages?", kind: "x", value: needsForeignPages ? "Yes" : "No", display: needsForeignPages ? "X in Yes" : "X in No", from: "Income → Dividends", pdfKey: needsForeignPages ? "TR2.Q5.yes" : "TR2.Q5.no", note: needsForeignPages ? "Needed because your foreign dividends or total dividends are over £500 (or foreign interest is over £2,000)." : "Only if your foreign income is limited to what this app covers.", online: "Tailor your return → Foreign income", keywords: "overseas sa106" });
  add({ form: S, page: "TR 2", section: q, box: "7", label: "Capital Gains Tax summary – do you need the pages and computations?", kind: "x", value: needsCgPages ? "Yes" : "No", display: needsCgPages ? "X in Yes · X in Computations provided" : "X in No", from: "Trades", pdfKey: needsCgPages ? "TR2.Q7.yes" : "TR2.Q7.no", note: needsCgPages ? `Needed because ${cgReasons.join(" and ")}.` : "Not needed: disposals under £50,000, gains under £3,000 and no loss to claim.", online: "Tailor your return → Capital gains", keywords: "cgt shares disposal sa108" });
  add({ form: S, page: "TR 2", section: q, box: "2, 3, 4, 6, 8, 9", label: "Self-employment, partnership, UK property, trusts, residence, additional information", kind: "text", value: null, display: "Answer these yourself", from: "Not covered by this app", note: "This app covers employment, savings, dividends, pensions, Gift Aid, child benefit and capital gains. Answer the other questions from your own records.", keywords: "self employed rental landlord partnership trust residence" });

  const inc = "Income – UK interest";
  const incD = "Income – dividends";
  money(S, "TR 3", inc, "1", "Taxed UK interest – the net amount after tax", down(y.interestTaxedNet), "Income → Savings interest", { pdfKey: "TR3.1", online: "UK interest", keywords: "bank building society" });
  money(S, "TR 3", inc, "2", "Untaxed UK interest", down(y.interestUk), "Income → Savings interest", { pdfKey: "TR3.2", online: "UK interest → Untaxed UK interest", keywords: "bank building society savings gross" });
  money(S, "TR 3", inc, "3", "Untaxed foreign interest (up to £2,000)", y.interestForeign <= 2000 ? down(y.interestForeign) : 0, "Income → Savings interest", { pdfKey: "TR3.3", online: "UK interest → Untaxed foreign interest", note: y.interestForeign > 2000 ? "Over £2,000, so it goes on the Foreign pages instead." : y.interestForeign > 0 ? "Name the country in ‘Any other information’ (TR 7, box 19)." : undefined, keywords: "overseas bank" });
  money(S, "TR 3", incD, "4", "Dividends from UK companies", down(y.dividendsUk), "Income → Dividends", { pdfKey: "TR3.4", online: "Dividends → UK company dividends", keywords: "shares uk dividend voucher" });
  money(S, "TR 3", incD, "5", "Other dividends (unit trusts, OEICs, investment trusts)", down(y.dividendsOther), "Income → Dividends", { pdfKey: "TR3.5", online: "Dividends → Other UK dividends", keywords: "funds accumulation units etf" });
  money(S, "TR 3", incD, "6", "Foreign dividends (up to £500) – net of foreign tax", hasForeignDiv && !needsForeignPages ? down(y.dividendsForeign - y.dividendsForeignTax) : 0, "Income → Dividends", { pdfKey: "TR3.6", online: "Dividends → Foreign dividends", note: needsForeignPages ? "Leave blank. Your foreign dividends go on the Foreign pages (SA106) instead." : undefined, keywords: "overseas us dividend withholding" });
  money(S, "TR 3", incD, "7", "Tax taken off foreign dividends", hasForeignDiv && !needsForeignPages ? up(y.dividendsForeignTax) : 0, "Income → Dividends", { pdfKey: "TR3.7", online: "Dividends → Foreign tax", note: needsForeignPages ? "Leave blank. Use the Foreign pages (SA106) instead." : undefined, keywords: "withholding w-8ben" });
  const oth = "Other UK income";
  money(S, "TR 3", oth, "17", "Other taxable income – before expenses and tax", down(y.otherIncome), "Income → Other income", { pdfKey: "TR3.17", online: "Other UK income", keywords: "casual miscellaneous" });
  money(S, "TR 3", oth, "18", "Total amount of allowable expenses", up(y.otherExpenses), "Income → Other income", { pdfKey: "TR3.18", online: "Other UK income" });
  money(S, "TR 3", oth, "19", "Any tax taken off box 17", up(y.otherTax), "Income → Other income", { pdfKey: "TR3.19", online: "Other UK income" });
  add({ form: S, page: "TR 3", section: oth, box: "21", label: "Description of income in boxes 17 and 20", kind: "text", value: y.otherIncome > 0 ? y.otherDescription || null : null, from: "Income → Other income", pdfKey: "TR3.21", online: "Other UK income" });

  const rel = "Tax reliefs – pensions";
  const pensionGross = y.pensionNetPaid / 0.8;
  money(S, "TR 4", rel, "1", "Payments to registered pension schemes (relief at source) – payments plus basic rate tax relief", down(pensionGross), "Income → Pension and Gift Aid", { pdfKey: "TR4.1", online: "Tax reliefs → Pension contributions → Relief at source", note: y.pensionNetPaid > 0 ? `You paid ${moneyText(down(y.pensionNetPaid))}. HMRC wants the gross figure: paid ÷ 0.8.` : undefined, keywords: "sipp personal pension contribution gross relief at source" });
  money(S, "TR 4", rel, "1.1", "Total of any ‘one-off’ payments in box 1", down(y.pensionOneOffNet / 0.8), "Income → Pension and Gift Aid", { pdfKey: "TR4.1.1", online: "Tax reliefs → Pension contributions → One-off payments", keywords: "sipp lump sum" });
  const ga = "Tax reliefs – charitable giving";
  money(S, "TR 4", ga, "5", "Gift Aid payments made in the year", down(y.giftAidNet), "Income → Pension and Gift Aid", { pdfKey: "TR4.5", online: "Tax reliefs → Charitable giving", keywords: "charity donation" });
  money(S, "TR 4", ga, "6", "Total of any ‘one-off’ payments in box 5", down(y.giftAidOneOff), "Income → Pension and Gift Aid", { pdfKey: "TR4.6", online: "Tax reliefs → Charitable giving" });

  const hic = "High Income Child Benefit Charge";
  const showHic = y.childBenefit > 0 && tax.adjustedNetIncome > 60000;
  money(S, "TR 5", hic, "1", "Total amount of Child Benefit you and your partner got", showHic ? down(y.childBenefit) : 0, "Income → Child Benefit", { pdfKey: "TR5.1#2", online: "High Income Child Benefit Charge", note: y.childBenefit > 0 && !showHic ? "Not needed: your adjusted net income is £60,000 or less." : undefined, keywords: "hicbc children" });
  add({ form: S, page: "TR 5", section: hic, box: "2", label: "Number of children you got Child Benefit for", kind: "count", value: showHic ? y.childCount : 0, from: "Income → Child Benefit", pdfKey: "TR5.2", online: "High Income Child Benefit Charge" });

  const supp = hasEmp || needsCgPages || needsForeignPages;
  add({ form: S, page: "TR 8", section: "Signing your form", box: "21", label: "If you’re enclosing separate supplementary pages, put ‘X’ in the box", kind: "x", value: supp ? "X" : null, from: "Automatic", pdfKey: "TR8.21", keywords: "declaration sign" });
  add({ form: S, page: "TR 8", section: "Signing your form", box: "22", label: "Declaration – sign and date", kind: "text", value: null, display: "Sign and date by hand", from: "You", keywords: "signature" });

  // ---------------- SA102 ----------------
  y.employments.forEach((e: Employment, i: number) => {
    const E = "SA102";
    const pg = i === 0 ? "E 1" : `E 1 (copy ${i + 1})`;
    const sec = `Employment${y.employments.length > 1 ? ` ${i + 1}` : ""}${e.employer ? ` – ${e.employer}` : ""}`;
    const pk = (k: string) => (i < 9 ? `E1.${k}@${i}` : undefined);
    const on = "Employment";
    money(E, pg, sec, "1", "Pay from this employment – the total from your P45 or P60, before tax", down(e.pay), "Income → Employment", { pdfKey: pk("1"), online: on, keywords: "salary wages p60 gross pay" });
    money(E, pg, sec, "2", "UK tax taken off pay in box 1", up(e.taxDeducted), "Income → Employment", { pdfKey: pk("2"), online: on, keywords: "paye tax paid p60" });
    money(E, pg, sec, "3", "Tips and other payments not on your P60", down(e.tips), "Income → Employment", { pdfKey: pk("3"), online: on });
    add({ form: E, page: pg, section: sec, box: "4", label: "PAYE tax reference of your employer", kind: "text", value: e.payeRef || null, from: "Income → Employment", pdfKey: pk("4"), online: on, keywords: "employer reference p60" });
    add({ form: E, page: pg, section: sec, box: "5", label: "Your employer’s name", kind: "text", value: e.employer || null, from: "Income → Employment", pdfKey: pk("5"), online: on });
    add({ form: E, page: pg, section: sec, box: "6", label: "Were you a director of this company?", kind: "x", value: e.director ? "Yes" : "No", display: e.director ? "X in Yes" : "X in No", from: "Income → Employment", pdfKey: pk(e.director ? "6.yes" : "6.no"), online: on });
    if (!e.director) add({ form: E, page: pg, section: sec, box: "7", label: "Was this company a close company?", kind: "x", value: "No", display: "X in No", from: "Automatic", pdfKey: pk("7.no"), note: "Assumed ‘No’ because you are not a director. Change by hand if that is wrong.", online: on });
    else add({ form: E, page: pg, section: sec, box: "7", label: "Was this company a close company?", kind: "x", value: null, display: "Answer yourself", from: "You", online: on });
    const b = sec + " · benefits (P11D)";
    money(E, pg, b, "9", "Company cars and vans", down(e.benCar), "Income → Employment → Benefits", { pdfKey: pk("9"), online: on + " → Benefits", keywords: "p11d company car bik lease benefit in kind section f g", note: "P11D section F (cars) and G (vans). Leave blank if the benefit was taxed through payroll." });
    money(E, pg, b, "10", "Fuel for company cars and vans", down(e.benFuel), "Income → Employment → Benefits", { pdfKey: pk("10"), online: on + " → Benefits", keywords: "p11d car fuel benefit", note: "P11D sections F and G." });
    money(E, pg, b, "11", "Private medical and dental insurance", down(e.benMedical), "Income → Employment → Benefits", { pdfKey: pk("11"), online: on + " → Benefits", keywords: "p11d health bupa medical insurance axa vitality section i", note: "P11D section I. Leave blank if the benefit was taxed through payroll." });
    money(E, pg, b, "12", "Vouchers, credit cards and excess mileage allowance", down(e.benVouchers), "Income → Employment → Benefits", { pdfKey: pk("12"), online: on + " → Benefits", keywords: "p11d", note: "P11D sections C and E." });
    money(E, pg, b, "13", "Goods and other assets provided by your employer", down(e.benGoods), "Income → Employment → Benefits", { pdfKey: pk("13"), online: on + " → Benefits", keywords: "p11d", note: "P11D sections A and L." });
    money(E, pg, b, "14", "Accommodation provided by your employer", down(e.benAccommodation), "Income → Employment → Benefits", { pdfKey: pk("14"), online: on + " → Benefits", keywords: "p11d", note: "P11D section D." });
    money(E, pg, b, "15", "Other benefits (including interest-free and low interest loans)", down(e.benOther), "Income → Employment → Benefits", { pdfKey: pk("15"), online: on + " → Benefits", keywords: "p11d loan", note: "Every figure marked 15 on the P11D, added together." });
    money(E, pg, b, "16", "Expenses payments received and balancing charges", down(e.benExpenses), "Income → Employment → Benefits", { pdfKey: pk("16"), online: on + " → Benefits", keywords: "p11d", note: "P11D section N." });
    const x = sec + " · expenses";
    money(E, pg, x, "17", "Business travel and subsistence expenses", up(e.expTravel), "Income → Employment → Expenses, or the Expenses finder", { pdfKey: pk("17"), online: on + " → Expenses", keywords: "mileage car train hotel phone calls expenses finder" });
    money(E, pg, x, "18", "Fixed deductions for expenses", up(e.expFixed), "Income → Employment → Expenses, or the Expenses finder", { pdfKey: pk("18"), online: on + " → Expenses", keywords: "flat rate uniform washing laundry expenses finder" });
    money(E, pg, x, "19", "Professional fees and subscriptions", up(e.expProfessional), "Income → Employment → Expenses, or the Expenses finder", { pdfKey: pk("19"), online: on + " → Expenses", keywords: "membership bcs iet expenses finder" });
    money(E, pg, x, "20", "Other expenses and capital allowances", up(e.expOther), "Income → Employment → Expenses, or the Expenses finder", { pdfKey: pk("20"), online: on + " → Expenses", keywords: "working from home wfh electricity equipment expenses finder" });
    void empTaxable;
  });

  // ---------------- SA106 ----------------
  if (needsForeignPages && hasForeignDiv) {
    const F = "SA106";
    const sec = "Dividends from foreign companies";
    add({ form: F, page: "F 2", section: sec, box: "A", label: "Country or territory code", kind: "text", value: y.foreignCountry || "USA", from: "Income → Dividends", online: "Foreign → Dividends from foreign companies", keywords: "country code usa" });
    money(F, "F 2", sec, "B", "Amount of income arising or received before any tax taken off", down(y.dividendsForeign), "Income → Dividends", { online: "Foreign → Dividends from foreign companies", keywords: "gross foreign dividend" });
    money(F, "F 2", sec, "C", "Foreign tax taken off or paid", up(y.dividendsForeignTax), "Income → Dividends", { online: "Foreign → Dividends from foreign companies", note: "Only up to the treaty rate (15% for US shares with a W-8BEN).", keywords: "withholding tax" });
    add({ form: F, page: "F 3", section: sec, box: "E", label: "To claim Foreign Tax Credit Relief – put ‘X’ in the box", kind: "x", value: y.dividendsForeignTax > 0 ? "X" : null, from: "Automatic", online: "Foreign → Foreign Tax Credit Relief", keywords: "ftcr" });
    money(F, "F 3", sec, "F", "Taxable amount – if claiming Foreign Tax Credit Relief, copy column B", down(y.dividendsForeignTax > 0 ? y.dividendsForeign : y.dividendsForeign), "Income → Dividends", { online: "Foreign → Dividends from foreign companies" });
    money(F, "F 3", sec, "6", "Total of column above (column F)", down(y.dividendsForeign), "Income → Dividends", { online: "Foreign → Dividends from foreign companies" });
    money(F, "F 1", "Foreign Tax Credit Relief", "2", "Total Foreign Tax Credit Relief on your income (only if you calculate your own tax)", up(tax.foreignTaxCredit), "Automatic", { online: "Foreign → Foreign Tax Credit Relief", note: "Optional. HMRC works this out if you leave it blank.", keywords: "ftcr" });
  }

  // ---------------- SA108 ----------------
  if (needsCgPages) {
    const G = "SA108";
    add({ form: G, page: "CG 1", section: "Top of the page", box: "1", label: "Your name", kind: "text", value: p.name || null, from: "Income → Your details", pdfKey: "CG1.1" });
    add({ form: G, page: "CG 1", section: "Top of the page", box: "2", label: "Your Unique Taxpayer Reference (UTR)", kind: "text", value: p.utr || null, from: "Income → Your details", pdfKey: "CG1.2" });
    const sections: [keyof typeof gains.byCategory, string, string, string[], string, string][] = [
      ["crypto", "CG 1", "Cryptoassets", ["13.1", "13.2", "13.3", "13.4", "13.5"], "CG1", "bitcoin crypto tokens"],
      ["other", "CG 2", "Other property, assets and gains", ["14", "15", "16", "17", "19"], "CG2", "other assets"],
      ["listed", "CG 2", "Listed shares and securities", ["23", "24", "25", "26", "27"], "CG2", "shares stocks etf quoted"],
      ["unlisted", "CG 3", "Unlisted shares and securities", ["31", "32", "33", "34", "35"], "CG3", "private company shares"],
    ];
    for (const [cat, page, title, bx, pfx, kw] of sections) {
      const c = gains.byCategory[cat];
      if (c.count === 0) continue;
      const on = `Capital gains summary → ${title}`;
      add({ form: G, page, section: title, box: bx[0], label: "Number of disposals", kind: "count", value: c.count, from: "Trades", pdfKey: `${pfx}.${bx[0]}`, online: on, keywords: kw + " how many sales" });
      money(G, page, title, bx[1], "Disposal proceeds", down(c.proceeds), "Trades", { pdfKey: `${pfx}.${bx[1]}`, online: on, keywords: kw + " sale value" });
      money(G, page, title, bx[2], "Allowable costs (including purchase price)", up(c.cost), "Trades", { pdfKey: `${pfx}.${bx[2]}`, online: on, keywords: kw + " cost basis fees" });
      money(G, page, title, bx[3], "Gains in the year, before losses", down(c.gains), "Trades", { pdfKey: `${pfx}.${bx[3]}`, online: on, keywords: kw + " profit" });
      money(G, page, title, bx[4], "Losses in the year", up(c.losses), "Trades", { pdfKey: `${pfx}.${bx[4]}`, online: on, keywords: kw + " loss" });
    }
    const ls = "Losses and adjustments";
    money(G, "CG 3", ls, "45", "Losses brought forward and used in-year", down(tax.cgLossesBfUsed), "Trades → Losses brought forward", { pdfKey: "CG3.45", online: "Capital gains summary → Losses", keywords: "earlier years losses" });
    money(G, "CG 3", ls, "47", "Losses available to be carried forward", down(tax.cgLossesCarriedForward), "Trades", { pdfKey: "CG3.47", online: "Capital gains summary → Losses", keywords: "carry forward future years" });
    add({ form: G, page: "CG 4", section: "Any other information", box: "54", label: "Computations", kind: "text", value: "Attach", display: "Attach the computations PDF from this app", from: "Return boxes → Downloads", note: "HMRC says you must enclose your computations with the summary pages.", online: "Capital gains summary → Attach computations", keywords: "attachment working" });
  }

  // ---------------- SA110 (optional) ----------------
  const C = "SA110";
  const cs = "Self Assessment (only if you calculate your own tax)";
  const opt = "Optional. If you file online, or on paper by 31 October, HMRC does the calculation for you.";
  money(C, "TC 1", cs, "1", "Total tax due before any payments on account", tax.balance + tax.paidOnAccount > 0 ? Math.round((tax.balance + tax.paidOnAccount) * 100) / 100 : 0, "Overview", { note: opt, display: tax.balance + tax.paidOnAccount > 0 ? "£" + (tax.balance + tax.paidOnAccount).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "Leave blank", keywords: "tax due bill owe" });
  money(C, "TC 1", cs, "2", "Total tax overpaid", tax.balance + tax.paidOnAccount < 0 ? -(tax.balance + tax.paidOnAccount) : 0, "Overview", { note: opt, display: tax.balance + tax.paidOnAccount < 0 ? "£" + (-(tax.balance + tax.paidOnAccount)).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "Leave blank", keywords: "refund repayment" });
  money(C, "TC 1", cs, "5", "Capital Gains Tax due", tax.cgt, "Overview", { note: opt, display: tax.cgt > 0 ? "£" + tax.cgt.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "Leave blank", keywords: "cgt" });
  money(C, "TC 1", "Payments on account", "11", `Your first payment on account for ${endYear}–${String(endYear + 1).slice(2)}`, tax.poaEach, "Overview", { note: opt, display: tax.poaEach > 0 ? "£" + tax.poaEach.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "Leave blank", keywords: "poa advance payment" });

  return { year, entries, tax, gains, needsCgPages, needsForeignPages, cgReasons };
}

/** The box list as a spreadsheet file (CSV with a marker so Excel reads the pound signs). */
export function returnCsv(state: AppState, year: TaxYear): string {
  const ret = buildReturn(state, year);
  const q = (s: unknown) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const rows = [["Form", "Page", "Section", "Box", "Label", "Enter", "Note"].map(q).join(",")];
  for (const e of ret.entries) rows.push([e.form, e.page, e.section, e.box, e.label, e.display, e.note || ""].map(q).join(","));
  return "\uFEFF" + rows.join("\r\n");
}
