# Tax Return Desk

A UK Self Assessment helper that runs on your own computer or home server. It tracks share and crypto trades, works out the tax due, plans SIPP pension contributions, finds employee expenses, and shows every figure next to its box on the return. The same code runs three ways: a local web app, a double-click Mac app, or a web app on a home NAS.

General information only, not tax or financial advice. HMRC's own calculation is the final figure. Not affiliated with HMRC, OpenAI or Google.

Buy me a coffee-style small donations are welcome and help me maintain the app.  https://ko-fi.com/ivomihaylov

## What it does

- **Income:** pay and tax from the P60, benefits from the P11D (company car, fuel, medical insurance and the rest), savings interest, dividends, pension payments, Gift Aid, Child Benefit.
- **Expenses finder:** yes or no questions for an employee (working from home, mileage, professional fees, uniform and washing, equipment, phone calls). It says what can be claimed, what cannot and why, then puts the totals in the right boxes.
- **Trades:** add trades by hand or paste a broker export with the columns `Date, Action, Symbol, Description, Quantity, Price, Fees & Comm, Amount`. It applies the same-day, 30-day and Section 104 pool rules, converts foreign currency with daily European Central Bank rates or a rate you type, and moves dividends to Income.
- **Tax due:** income tax, Capital Gains Tax, the High Income Child Benefit Charge and payments on account, with the balance to pay or the refund.
- **SIPP planner:** how much to pay into a pension to clear the bill, or to make the tax relief match it, within the annual allowance.
- **Return boxes:** every value next to its form, page and box (SA100, SA102, SA106, SA108, SA110), with search and copy. For 2025-26 it prints your figures onto HMRC's official PDF forms (SA100, SA102, SA108) and adds a Capital Gains workings sheet. Also a spreadsheet of all boxes, and backup and restore.
- **Assistant (optional):** answers questions about your return with your own OpenAI or Google Gemini key.

Tax years 2025-26 and 2026-27. HMRC publishes the 2026-27 forms in April 2027, so that year has the box list only.

## What it does not cover

Self-employment (SA103), property income, student loans and Scottish income tax rates. Trading is treated as investing under Capital Gains Tax, not as a business. Figures are estimates for England, Wales and Northern Ireland.

## Run it on your computer

1. Install Node.js 20 or newer from https://nodejs.org (choose the LTS version).
2. Open a terminal in this folder and run `node standalone.mjs`.

The first run installs the build tools and builds the app, which can take a minute. After that it starts in a second or two and opens http://localhost:4173 in your browser. Press Ctrl+C in the terminal to stop it.

- **Your figures stay on this computer,** in `data/my-return.json` in this folder. Copy that file to back it up.
- **Only this computer can reach it.** The app listens on 127.0.0.1.
- **Another port:** `PORT=4180 node standalone.mjs` (Windows PowerShell: `$env:PORT=4180; node standalone.mjs`).

## Mac app

The Mac app has its own window and its own copy of the fonts. It runs on Intel and Apple Silicon Macs, on macOS 12 or later.

1. Run `desktop/build.sh`. Two apps appear in `desktop/out/`: one for Apple Silicon (`arm64`) and one for Intel (`x64`).
2. Copy both to a Mac.
3. On the Mac, join them into one app for both kinds of Mac: `desktop/make-universal.sh "<arm64>/Tax Return Desk.app" "<x64>/Tax Return Desk.app" "/Applications/Tax Return Desk.app"`. This also signs it for local use.

If you only need one kind of Mac, skip step 3: copy that one app to `/Applications` and sign it with `xattr -cr "/Applications/Tax Return Desk.app" && codesign --force --deep --sign - "/Applications/Tax Return Desk.app"`.

- **Where figures are saved:** `~/Library/Application Support/Tax Return Desk/data/my-return.json`.
- **First launch on another Mac:** macOS blocks it because the app is not registered with Apple. Open System Settings, Privacy & Security, and click Open Anyway.
- **After updating the app:** if you saved an AI key, macOS may ask once for your login password. Choose Always Allow.

## NAS or any web server with PHP

Every device on the home network opens the same return in a browser. The pages do the sums in the browser; one PHP file (`nas/api.php`) saves the figures, fetches exchange rates and talks to the AI provider. Needs a web server that honours `.htaccess` and PHP 7.4 or newer with curl.

1. Run `nas/build.sh`. It makes `nas/out/taxdesk`.
2. Copy that folder into the web share.
3. Open `http://your-nas/taxdesk/`.

- **One folder holds everything.** Figures, settings and any AI key are in `taxdesk/data/`, as guarded files that the web server refuses to serve. Copying the `taxdesk` folder is a full backup.
- **Updating:** replace everything except `data/` and `config.php`.
- **No password.** It answers only on the home network (`config.php`). Keep that on, and do not expose the folder to the internet.
- **Two devices at once:** the second one is told and offered "Load the latest". Nothing is overwritten silently.

## Assistant (optional)

It is off until you add a key from [OpenAI](https://platform.openai.com/api-keys) or [Gemini](https://aistudio.google.com/apikey). Click Assistant, choose the provider, paste the key, then Save and start.

- **What is sent:** your question and the tax rates for the year. With "Include my figures" on, also your totals, box values and a summary of your trades. Never your name, UTR, National Insurance number, date of birth or employer names.
- **Cost:** the provider may charge your account for each question.
- **AI can be wrong.** Check anything important on GOV.UK before you file.

## Privacy

Everything is kept on your own computer or server. There is no developer server and no tracking. [PRIVACY.md](PRIVACY.md) lists what is stored and what each outside service receives.

## Layout

- `shared/` the tax, Capital Gains, SIPP, expenses, box map, import and PDF logic, used by every version
- `client/` the interface (React, Tailwind)
- `server/` the built-in server, and the blank HMRC forms in `server/forms/`
- `desktop/` the Mac app shell (Electron) and its build scripts
- `nas/` the PHP side for the NAS version, plus `build.sh`
- `scripts/` tests and stand-in AI services

## Tests

```
npx tsx scripts/test-import.ts     # import and expenses checks
npx tsc --noEmit -p .              # type check
node scripts/qa-flows.mjs <address> 1280 [php|node|nas]   # every screen, in a real browser
```

[FLOWS.md](FLOWS.md) lists the flows and how to start each version for the browser test. The example figures in the app and the tests are invented.

## Credits

- **HMRC forms:** the blank SA100, SA102 and SA108 forms in `server/forms/` are © Crown copyright, published by HM Revenue & Customs on [GOV.UK](https://www.gov.uk/self-assessment-tax-return-forms). Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
- **Exchange rates:** European Central Bank reference rates, fetched through [Frankfurter](https://frankfurter.dev/). Source: ECB statistics.
- **Fonts:** [General Sans](https://www.fontshare.com/fonts/general-sans) from Fontshare, under the [ITF Free Font License](https://www.fontshare.com/licenses/ffl), and [JetBrains Mono](https://www.jetbrains.com/lp/mono/), under the SIL Open Font License. No font files are in this repository. The local version loads them from Fontshare and Google Fonts; the Mac and NAS builds download them into your own copy. The ITF licence does not allow passing its font files on, so do not publish a built copy that contains them.
- **Built with:** React, Vite, Tailwind CSS, Radix UI, lucide icons, Express, Electron and pdf-lib.

## Licence

[MIT](LICENSE) for the code. The HMRC forms, exchange rates and fonts keep their own terms, listed above.
