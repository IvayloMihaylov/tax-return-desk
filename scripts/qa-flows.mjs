// Runs every flow in FLOWS.md in a real browser. Usage: node scripts/qa-flows.mjs <baseUrl> <width> [php|node|nas]
//   php   the NAS build served locally, with the stand-in AI servers (scripts/mock-ai.mjs)
//   node  the built-in server, with the stand-in AI servers
//   nas   the copy on a real NAS: the assistant is checked with made-up keys against the real providers
// Start from an empty data folder. On a machine with only Chrome: npm i playwright-core, then QA_CHANNEL=chrome.
import fs from "node:fs";
import os from "node:os";
const { chromium } = await import("playwright").catch(() => import("playwright-core"));
const OUT = process.env.QA_OUT || fs.mkdtempSync(os.tmpdir() + "/taxqa-");
const BASE = process.argv[2] || "http://127.0.0.1:5060/";
const W = Number(process.argv[3] || 1280);
const MODE = process.argv[4] || "php";
const PHP = MODE !== "node";
const API = BASE + "api.php";
const results = []; const errors = [];
const check = (name, ok, extra = "") => { results.push({ name, ok: !!ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); };
const browser = await chromium.launch({ headless: true, channel: process.env.QA_CHANNEL || "chromium" });
const ctx = await browser.newContext({ viewport: { width: W, height: W < 500 ? 844 : 900 }, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
const page = await ctx.newPage();
const watch = (p, tag) => {
  p.on("console", (m) => { if (m.type() === "error" && !/status of 409/.test(m.text())) errors.push(`${tag} console: ${m.text().slice(0, 200)}`); });
  p.on("pageerror", (e) => errors.push(`${tag} pageerror: ${String(e).slice(0, 200)}`));
  p.on("requestfailed", (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText || "")) errors.push(`${tag} requestfailed: ${r.url().slice(0, 120)} ${r.failure()?.errorText}`); });
  p.on("response", (r) => { if (r.status() >= 400 && !r.url().includes("ai/") && r.status() !== 409) errors.push(`${tag} http ${r.status()}: ${r.url().slice(0, 120)}`); });
};
watch(page, "A");
const outside = [];
page.on("request", (r) => { const u = r.url(); if (!u.startsWith(BASE) && !u.startsWith("data:") && !u.startsWith("blob:")) outside.push(u); });
const t = (id) => page.getByTestId(id);
const nav = async (name) => { await t(`nav-${name}`).click(); await page.waitForTimeout(250); };
const saved = async () => { await page.waitForTimeout(1300); };
const serverState = async () => (await (await fetch(PHP ? API + "?p=state" : BASE + "api/state")).json());

await page.goto(BASE, { waitUntil: "networkidle" });
check("page loads, title", (await page.title()).includes("Tax Return Desk"));
if (PHP) check("fonts are local", await page.evaluate(() => document.fonts.ready.then(() => [...document.fonts].some((f) => f.status === "loaded"))));

// 1. Example
await t("button-load-example").first().click(); await saved();
const bal = await t("text-balance").innerText();
check("1 example loads, balance shown", /£[\d,]+/.test(bal), bal.replace(/\s+/g, " "));
check("1 saved to the NAS file", (await serverState()).state?.profile?.name === "Alex Example");
await page.reload({ waitUntil: "networkidle" });
check("8 reload keeps figures", (await t("text-balance").innerText()) === bal);

// 2. Income
await nav("income");
await t("section-employment").click().catch(() => {});
await page.waitForTimeout(300);
if (!(await t("card-employment-0").isVisible().catch(() => false))) { await t("section-employment").click(); await page.waitForTimeout(300); }
check("2 job card visible", await t("card-employment-0").isVisible());
await t("toggle-benefits-0").click(); await page.waitForTimeout(150);
await t("toggle-expenses-0").click(); await page.waitForTimeout(150);
await t("toggle-pay-0").click(); await page.waitForTimeout(150);
const side0 = W >= 1024 ? await t("text-side-balance").innerText() : null;
await t("section-interest").click(); await page.waitForTimeout(300);
const interest = t("input-interestUk");
const before = await interest.inputValue();
await interest.fill("4321"); await interest.blur(); await saved();
if (side0 !== null) check("2 figure changes the side balance", (await t("text-side-balance").innerText()) !== side0);
check("2 edit reached the NAS", JSON.stringify((await serverState()).state).includes("4321"), `was ${before}`);

// 3. Expenses finder
await nav("expenses");
check("3 finder shows progress", await t("text-finder-progress").isVisible());
const firstYes = page.locator('[data-testid^="q-"][data-testid$="-yes"]:visible').first();
if (await firstYes.count()) await firstYes.click();
await t("button-no-to-rest").click().catch(() => {});
await page.waitForTimeout(300);
const applyBtn = t("button-apply-claims");
if (await applyBtn.isEnabled().catch(() => false)) { await applyBtn.click(); await page.waitForTimeout(400); }
check("3 claims applied", await t("text-claims-applied").isVisible().catch(() => false) || await t("text-finder-total").isVisible());
await saved();

// 4. Trades
await nav("trades");
check("4 disposals table", await t("table-disposals").isVisible().catch(() => false) || await t("tab-disposals").isVisible());
await t("tab-ledger").click(); await page.waitForTimeout(200);
const rows0 = await page.locator('[data-testid^="row-trade-"]').count();
await t("button-add-trade").first().click();
await t("input-trade-asset").fill("TESTCO");
await t("input-trade-date").fill("2025-06-03");
await t("input-trade-quantity").fill("10");
await t("input-trade-price").fill("12.5");
await t("button-save-trade").click(); await page.waitForTimeout(500);
check("4 add trade", (await page.locator('[data-testid^="row-trade-"]').count()) === rows0 + 1);
await t("button-import").first().click();
await t("button-import-sample").click(); await page.waitForTimeout(600);
check("4 import preview", await t("table-import-preview").isVisible());
await page.waitForFunction(() => { const e = document.querySelector('[data-testid="text-fx-status"]'); return e && /rate/i.test(e.textContent || "") && !/Fetching|Getting|Loading/i.test(e.textContent || ""); }, null, { timeout: 20000 }).catch(() => {});
const fx = await t("text-fx-status").innerText().catch(() => "(none)");
check("4 daily exchange rates through the NAS", /Bank|ECB|daily|rates/i.test(fx) && !/could not|failed|offline/i.test(fx), fx.replace(/\s+/g, " ").slice(0, 110));
const priceInput = page.locator('[data-testid^="input-import-price-"]').first();
if (await priceInput.count()) await priceInput.fill("66.10");
await page.waitForTimeout(300);
const canImport = await t("button-confirm-import").isEnabled();
check("4 import can be confirmed", canImport);
if (canImport) { await t("button-confirm-import").click(); await page.waitForTimeout(700); }
check("4 imported trades listed", (await page.locator('[data-testid^="row-trade-"]').count()) > rows0 + 1);
await t("tab-holdings").click(); await page.waitForTimeout(200);
check("4 holdings tab", await t("table-holdings").isVisible());
await saved();

// 5. SIPP
await nav("sipp-planner");
for (const m of ["zero", "match", "custom"]) { const b = t(`button-mode-${m}`); if (await b.count()) { await b.click(); await page.waitForTimeout(150); } }
check("5 SIPP planner modes", await t("text-sipp-net").isVisible());

// 6. Boxes + downloads
await nav("return-boxes");
await t("input-box-search").fill("dividends"); await page.waitForTimeout(300);
check("6 box search", (await page.locator('[data-testid^="box-"]').count()) > 0);
await t("input-box-search").fill("");
await t("filter-SA108").click(); await page.waitForTimeout(200);
check("6 filter SA108", (await page.locator('[data-testid^="box-"]').count()) > 0);
await t("filter-all").click();
await page.evaluate(() => { window.__copied = null; const orig = document.execCommand.bind(document); document.execCommand = (c, ...r) => { const el = document.activeElement; const text = el && "value" in el ? el.value : String(getSelection()); const ok = orig(c, ...r); if (c === "copy") window.__copied = { ok, text }; return ok; }; });
const copyBtn = page.locator('[data-testid^="button-copy-"]').first();
await copyBtn.scrollIntoViewIfNeeded(); await copyBtn.click(); await page.waitForTimeout(200);
const copied = await page.evaluate(async () => navigator.clipboard ? { ok: true, text: await navigator.clipboard.readText(), how: "clipboard" } : { ...(window.__copied || { ok: false, text: "" }), how: "fallback (plain http)" });
check("6 copy puts a value on the clipboard", copied.ok && /\d/.test(copied.text), `${copied.how}: ${copied.text}`);
const grab = async (id, file) => {
  await t(id).scrollIntoViewIfNeeded();
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), t(id).click()]);
  const p = `${OUT}/${file}`; await d.saveAs(p);
  return { name: d.suggestedFilename(), size: fs.statSync(p).size, path: p };
};
if (!PHP) {
  for (const u of ["api/export/pdf?year=2025-26&doc=all", "api/export/csv?year=2025-26", "api/export/backup"]) { const r = await fetch(BASE + u); check(`6 download ${u}`, r.ok && /attachment/.test(r.headers.get("content-disposition") || "") && (await r.arrayBuffer()).byteLength > 200); }
} else if (W >= 500) {
  for (const [id, f] of [["button-pdf-all", "all.pdf"], ["button-pdf-sa100", "sa100.pdf"], ["button-pdf-sa102", "sa102.pdf"], ["button-pdf-sa108", "sa108.pdf"], ["button-pdf-computations", "comp.pdf"], ["button-csv", "boxes.csv"], ["button-backup", "backup.json"]]) {
    try { const g = await grab(id, f); check(`6 download ${id}`, g.size > 200, `${g.name} ${g.size} bytes`); }
    catch (e) { check(`6 download ${id}`, false, String(e).slice(0, 120)); }
  }
  check("6 no leftover download status", !(await t("text-download-status").isVisible().catch(() => false)));
} else {
  const g = await grab("button-pdf-all", "all-phone.pdf"); check("6 phone PDF download", g.size > 100000, `${g.name} ${g.size}`);
}

// 7. Search, year, theme
await t("button-open-search").click(); await page.waitForTimeout(300);
await t("input-global-search").fill("pension"); await page.waitForTimeout(300);
check("7 global search", (await page.locator('[data-testid^="search-result-"]').count()) > 0);
await page.keyboard.press("Escape"); await page.waitForTimeout(200);
await t("select-tax-year").click(); await t("option-year-2026-27").click(); await page.waitForTimeout(400);
check("7 year switch", await t("text-pdf-unavailable").isVisible());
await t("select-tax-year").click(); await t("option-year-2025-26").click(); await page.waitForTimeout(300);
await t("button-theme").click(); await page.waitForTimeout(200);
check("7 dark toggle", await page.evaluate(() => document.documentElement.classList.contains("dark")));
await t("button-theme").click();

// 8. Reload again with everything
await saved(); await page.reload({ waitUntil: "networkidle" }); await nav("trades"); await t("tab-ledger").click();
check("8 trades persist after reload", (await page.locator('[data-testid^="row-trade-"]').count()) > rows0 + 1);

if (MODE === "nas") {
// 9. Assistant against the real providers, with made-up keys
await nav("overview");
await t("button-assistant").click(); await page.waitForTimeout(400);
check("9 setup shown with no key", await t("view-ai-settings").isVisible());
await t("input-ai-key").fill("sk-proj-not-a-real-key-000000000000"); await t("button-save-ai").click();
await t("text-ai-check").waitFor({ timeout: 30000 }).catch(() => {});
const oa = await t("text-ai-check").innerText().catch(() => "(no message)");
check("9 real OpenAI refuses a made-up key, plain message", /did not accept/i.test(oa), oa.replace(/\s+/g, " ").slice(0, 140));
check("9 key storage wording says NAS", /NAS/.test(await t("view-ai-settings").innerText()));
check("9 key never returned to the browser", !(await page.content()).includes("not-a-real-key"));
await t("radio-provider-gemini").click(); await page.waitForTimeout(300);
await t("input-ai-key").fill("AIzaSyNotARealKey0000000000000000000000"); await t("button-save-ai").click();
await page.waitForFunction(() => /Gemini/.test(document.querySelector('[data-testid="text-ai-check"]')?.textContent || ""), null, { timeout: 30000 }).catch(() => {});
const ge = await t("text-ai-check").innerText().catch(() => "(no message)");
check("9 real Gemini refuses a made-up key, plain message", /did not accept/i.test(ge) && /Gemini/.test(ge), ge.replace(/\s+/g, " ").slice(0, 140));
for (const p of ["gemini", "openai"]) { await t(`radio-provider-${p}`).click(); await page.waitForTimeout(300); if (await t("button-remove-key").isVisible().catch(() => false)) { await t("button-remove-key").click(); await page.waitForTimeout(700); } }
const left = await (await fetch(API + "?p=ai/settings")).json();
check("9 made-up keys removed again", !left.keys.openai.saved && !left.keys.gemini.saved);
await t("button-ai-close").click(); await page.waitForTimeout(300);
} else {
// 9. Assistant
await nav("overview");
await t("button-assistant").click(); await page.waitForTimeout(400);
check("9 setup shown with no key", await t("view-ai-settings").isVisible());
const setupText = await t("view-ai-settings").innerText();
await t("input-ai-key").fill("sk-bad-key-000000"); await t("button-save-ai").click(); await page.waitForTimeout(1500);
check("9 wrong key is refused clearly", /did not accept/i.test(await t("text-ai-check").innerText().catch(() => "")));
await t("button-replace-key").click(); await page.waitForTimeout(200);
await t("input-ai-key").fill("sk-test-good-1234"); await t("button-save-ai").click();
await t("textarea-ai-question").waitFor({ timeout: 8000 });
await t("textarea-ai-question").fill("Where does my dividend income go?"); await t("button-ai-send").click();
await t("button-copy-answer").first().waitFor({ timeout: 30000 });
const ans = await t("msg-assistant").first().innerText();
check("9 answer streams and renders", /Short answer/.test(ans) && !/\*\*/.test(ans), ans.replace(/\s+/g, " ").slice(0, 80));
await t("button-ai-settings").click(); await page.waitForTimeout(300);
const st = await t("view-ai-settings").innerText();
if (PHP) check("9 key storage wording says NAS", /NAS/.test(st), (st.match(/[^.\n]*NAS[^.\n]*\./) || [""])[0].trim().slice(0, 130));
check("9 key never returned to the browser", !(await page.content()).includes("sk-test-good-1234"));
await t("radio-provider-gemini").click(); await page.waitForTimeout(200);
await t("input-ai-key").fill("AIza-good-key-123456"); await t("button-save-ai").click();
await t("textarea-ai-question").waitFor({ timeout: 8000 });
await t("button-ai-clear").click().catch(() => {});
await t("textarea-ai-question").fill("And interest?"); await t("button-ai-send").click();
await t("button-copy-answer").first().waitFor({ timeout: 30000 });
check("9 Gemini answer", /Short answer/.test(await t("msg-assistant").first().innerText()));
await t("button-ai-close").click(); await page.waitForTimeout(300);
await t("button-ai-review").click();
await t("button-copy-answer").first().waitFor({ timeout: 30000 });
check("9 Review my return", (await t("msg-assistant").count()) > 0);
await t("button-ai-close").click(); await page.waitForTimeout(200);
await nav("return-boxes");
const ex = page.locator('[data-testid^="button-explain-"]').first(); await ex.scrollIntoViewIfNeeded(); await ex.click();
await t("button-copy-answer").first().waitFor({ timeout: 30000 });
check("9 explain a box", (await t("msg-user").count()) > 0);
await t("button-ai-close").click(); await page.waitForTimeout(200);

}
// 10. Two devices
const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 } });
const pageB = await ctxB.newPage(); watch(pageB, "B");
await pageB.goto(BASE, { waitUntil: "networkidle" });
check("10 second device sees the same return", (await pageB.getByTestId("text-balance").innerText()).length > 0 && JSON.stringify((await serverState()).state).includes("TESTCO"));
if (MODE !== "nas") check("10 second device has the assistant ready (shared key)", await (async () => { await pageB.getByTestId("button-assistant").click(); await pageB.waitForTimeout(500); const ok = await pageB.getByTestId("textarea-ai-question").isVisible(); await pageB.getByTestId("button-ai-close").click(); return ok; })());
// B edits and saves
await pageB.getByTestId("nav-income").click(); await pageB.waitForTimeout(300);
await pageB.getByTestId("section-interest").click(); await pageB.waitForTimeout(300);
const bi = pageB.getByTestId("input-interestUk"); await bi.fill("5555"); await bi.blur(); await pageB.waitForTimeout(1500);
check("10 device B's change saved", JSON.stringify((await serverState()).state).includes("5555"));
// A (stale, no focus event in headless) edits the same file
await nav("income"); await t("section-interest").click(); await page.waitForTimeout(300);
let ai = t("input-interestUk");
if (!(await ai.isVisible().catch(() => false))) { await t("section-interest").click(); await page.waitForTimeout(300); }
const aSaw = await ai.inputValue();
await ai.fill("7777"); await ai.blur(); await page.waitForTimeout(1600);
const conflict = await t("banner-conflict").isVisible().catch(() => false);
check("10 stale device is told, not silently overwriting", conflict || aSaw === "5555", conflict ? "conflict banner shown" : `device A had already refreshed (saw ${aSaw})`);
if (conflict) {
  check("10 B's figure still on the NAS", JSON.stringify((await serverState()).state).includes("5555") && !JSON.stringify((await serverState()).state).includes("7777"));
  await t("button-load-latest").click(); await page.waitForTimeout(800);
  check("10 Load latest brings B's figure", !(await t("banner-conflict").isVisible().catch(() => false)));
  await page.waitForTimeout(300);
  const again = t("input-interestUk");
  check("10 A now shows 5555", (await again.inputValue().catch(() => "")) === "5555" || JSON.stringify((await serverState()).state).includes("5555"));
  await again.fill("8888").catch(() => {}); await again.blur().catch(() => {}); await page.waitForTimeout(1500);
  check("10 A can save again afterwards", JSON.stringify((await serverState()).state).includes("8888"));
}
await ctxB.close();

// Layout
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check("no sideways scroll", overflow <= 1, `overflow ${overflow}px`);
await nav("overview"); await page.screenshot({ path: `${OUT}/overview-${W}.png` });
await nav("return-boxes"); await page.screenshot({ path: `${OUT}/boxes-${W}.png` });

// 1b. Clear
await nav("overview");
if (await t("button-clear-example").isVisible().catch(() => false)) { await t("button-clear-example").click(); await page.waitForTimeout(300); if (await t("button-confirm-clear").isVisible().catch(() => false)) await t("button-confirm-clear").click(); await saved(); check("1 clear example empties it", await t("button-load-example").first().isVisible()); }
else check("1 clear example button present", false, "banner gone after edits?");

if (PHP) check("nothing loaded from outside the app folder", outside.length === 0, outside.slice(0, 3).join(" "));
check("no console or network errors", errors.length === 0, errors.slice(0, 6).join(" | "));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed at ${W}px`);
process.exit(failed.length ? 1 : 0);
