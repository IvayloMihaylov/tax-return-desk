import { parseImport, buildImport, parseMoney, parseDate, fxNeeds, rateOn } from "../shared/importer";
import { assessClaims, emptyClaims } from "../shared/claims";
import { exampleState, normaliseState } from "../shared/model";
import assert from "node:assert/strict";

const T = "\t";
const sample = [
  ["Date", "Action", "Symbol", "Description", "Quantity", "Price", "Fees & Comm", "Amount"],
  ["12/15/2025", "Qualified Dividend", "EBAY", "EBAY INC", "", "", "", "$82.00"],
  ["12/15/2025", "NRA Tax Adj", "EBAY", "EBAY INC", "", "", "", "-$12.30"],
  ["11/20/2025", "Sell", "EBAY", "EBAY INC", "100", "$76.50", "$0.25", "$7,649.75"],
  ["09/10/2025 as of 09/09/2025", "Stock Plan Activity", "EBAY", "EBAY INC", "40", "", "", ""],
  ["08/04/2025", "Buy", "VOO", "VANGUARD S&P 500 ETF", "10", "$570.10", "", "-$5,701.00"],
  ["07/21/2025", "Sell", "EBAY", "EBAY INC", "-250", "$68.40", "$12.00", "$17,088.00"],
  ["07/01/2025", "Wire Funds", "", "WIRED FUNDS DISBURSED", "", "", "", "-$10,000.00"],
  ["06/30/2025", "Credit Interest", "", "SCHWAB1 INT 05/29-06/27", "", "", "", "$3.11"],
  ["06/16/2025", "Reinvest Dividend", "VOO", "VANGUARD S&P 500 ETF", "", "", "", "$17.44"],
  ["06/16/2025", "Reinvest Shares", "VOO", "VANGUARD S&P 500 ETF", "0.0316", "$551.90", "", "-$17.44"],
  ["03/14/2025", "Qualified Dividend", "EBAY", "EBAY INC", "", "", "", "$120.00"],
  ["01/16/2026", "Sell to Open", "EBAY 01/16/2026 70.00 C", "CALL EBAY", "1", "$1.20", "$0.66", "$119.34"],
  ["Transactions Total", "", "", "", "", "", "", "$9,000.00"],
].map((r) => r.join(T)).join("\n");

assert.equal(parseMoney("$1,234.56"), 1234.56);
assert.equal(parseMoney("-$12.30"), -12.3);
assert.equal(parseMoney("($5.00)"), -5);
assert.equal(parseMoney(""), null);
assert.equal(parseMoney("abc"), null);
assert.equal(parseDate("09/10/2025 as of 09/09/2025", "mdy"), "2025-09-09");
assert.equal(parseDate("21/07/2025", "dmy"), "2025-07-21");
assert.equal(parseDate("21 Jul 2025", "mdy"), "2025-07-21");

const p = parseImport(sample);
assert.equal(p.format, "broker");
assert.equal(p.dateOrder, "mdy");
assert.equal(p.dateOrderSure, true);
assert.equal(p.currency, "USD");
assert.equal(p.rows.length, 12, "totals line dropped");
const kinds = p.rows.map((r) => r.kind).join(",");
assert.equal(kinds, "dividend,tax,trade,trade,trade,trade,skip,interest,dividend,trade,dividend,skip");
const plan = p.rows[3];
assert.equal(plan.date, "2025-09-09"); assert.equal(plan.price, null); assert.equal(plan.side, "buy");
assert.equal(p.rows[5].quantity, 250);

const needs = fxNeeds(p)!;
assert.deepEqual(needs.currencies, ["USD"]); assert.equal(needs.from, "2025-03-14"); assert.equal(needs.to, "2025-12-15");

const ex = exampleState();
let b = buildImport(p, { existing: ex.trades, rate: () => 1.25 });
assert.equal(b.counts["needs-price"], 1);
assert.equal(b.counts.duplicate, 1, "EBAY 250 sale already in the example");
assert.equal(b.counts.import, 3);
assert.equal(b.counts.skipped, 3, "wire, option, and the March dividend in 2024-25");
assert.equal(b.counts.income, 4);
assert.equal(b.income["2025-26"]!.dividends, Math.round(((82 + 17.44) / 1.25) * 100) / 100);
assert.equal(b.income["2025-26"]!.tax, 9.84);
assert.equal(b.income["2025-26"]!.interest, 2.49);
b = buildImport(p, { existing: ex.trades, rate: () => 1.25, prices: { [plan.line]: 66.2 } });
assert.equal(b.counts.import, 4);
assert.equal(b.trades.find((t) => t.quantity === 40)!.price, 66.2);
b = buildImport(p, { existing: [], rate: () => null });
assert.equal(b.counts["needs-rate"], 4 + 4);

// CSV with quotes, no header, different order via header
const csv = `"Transactions  for account XXXX-123 as of 12/26/2026"\n"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"\n"03/02/2026","Buy","MSFT","MICROSOFT CORP","5","$400.00","","-$2,000.00"\n"Transactions Total","","","","","","","-$2,000.00"`;
const c = parseImport(csv);
assert.equal(c.rows.length, 1); assert.equal(c.rows[0].price, 400); assert.equal(c.dateOrderSure, false); assert.equal(c.rows[0].date, "2026-03-02");
assert.equal(parseImport(csv, { dateOrder: "dmy" }).rows[0].date, "2026-02-03");
const reordered = parseImport("Symbol,Action,Date,Amount,Quantity\nAAPL,Buy,2025-05-06,-1000,4");
assert.equal(reordered.rows[0].price, 250);
const noHeader = parseImport(["07/21/2025", "Buy", "EBAY", "EBAY", "10", "$50.00", "", "-$500.00"].join(T));
assert.equal(noHeader.format, "broker"); assert.equal(noHeader.rows[0].side, "buy");

// simple layout still works
const s = parseImport("date, asset, buy/sell, quantity, price, fees, currency, fx rate, kind\n2025-07-21, EBAY, sell, 250, 68.40, 12, USD, 1.349\n21/11/2025, VWRL, buy, 50, 118.90, 9.95\nrubbish line");
assert.equal(s.format, "simple");
const sb = buildImport(s, { existing: [], rate: () => null });
assert.equal(sb.trades.length, 2); assert.equal(sb.trades[0].fxRate, 1.349); assert.equal(sb.trades[1].date, "2025-11-21"); assert.equal(sb.counts.skipped, 1);

assert.equal(rateOn({ "2025-07-18": { USD: 1.34 } }, "USD", "2025-07-20"), 1.34);
assert.equal(rateOn({}, "USD", "2025-07-20"), null);

// claims
const a = { ...emptyClaims(), wfh: "yes" as const, wfhRequired: "yes" as const, wfhWeeks: 46 };
let r = assessClaims("2025-26", a);
assert.equal(r.items.wfh.amount, 276); assert.equal(r.totals.expOther, 276); assert.equal(r.checked.expOther, false);
assert.equal(assessClaims("2026-27", a).items.wfh.status, "blocked");
assert.equal(assessClaims("2025-26", { ...a, wfhRequired: "no" }).items.wfh.status, "blocked");
assert.equal(assessClaims("2025-26", { ...a, wfhEmployerPaid: 312 }).items.wfh.status, "blocked");
assert.equal(assessClaims("2025-26", { ...a, wfhExact: 400, wfhEmployerPaid: 100 }).items.wfh.amount, 300);
r = assessClaims("2025-26", { ...emptyClaims(), ownCar: "yes", ownCarMiles: 12000, ownCarPaid: 1000 });
assert.equal(r.items.ownCar.amount, 4500 + 500 - 1000);
assert.equal(assessClaims("2026-27", { ...emptyClaims(), ownCar: "yes", ownCarMiles: 1000 }).items.ownCar.amount, 550);
assert.equal(assessClaims("2025-26", { ...emptyClaims(), ownCar: "yes", ownCarMiles: 100, ownCarPaid: 60 }).items.ownCar.status, "blocked");
r = assessClaims("2025-26", { ...emptyClaims(), uniform: "yes", fees: "yes", feesAmount: 180, equipment: "no", wfh: "no", calls: "yes", callsAmount: 20, travel: "no", ownCar: "no", companyCar: "yes", companyCarCost: 300, companyCarPaid: 120 });
assert.deepEqual(r.totals, { expTravel: 200, expFixed: 60, expProfessional: 180, expOther: 0 });
assert.equal(r.total, 440); assert.equal(r.answered, 8); assert.ok(Object.values(r.checked).every(Boolean));

// older saves get default answers
const old: any = JSON.parse(JSON.stringify(exampleState())); delete old.years["2025-26"].claims;
assert.equal(normaliseState(old).years["2025-26"].claims.uniformRate, 60);
console.log("all import and claims checks passed");
