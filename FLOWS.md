# Main flows (re-test after every edit)

1. Load example -> Overview shows the balance; "Clear example" empties it.
2. Income: sections open one at a time; job card has Pay / Benefits (P11D) / Expenses tabs; figures change the side balance.
3. Expenses finder: answer yes/no -> verdict per topic -> "Replace expenses in my return" -> boxes 17-20 update.
4. Trades: add-trade dialog; import dialog (broker layout and simple layout), preview, price for share awards, daily or single exchange rate, dividends to Income; tabs Sales / All trades / Holdings.
5. SIPP planner: zero / match / custom modes; year-closed banner.
6. Return boxes: search, filter, copy; PDF, CSV and backup downloads.
7. Global search ("/"), tax-year switch, dark toggle.
8. Save and reload: figures persist per browser through /api/state.
9. Assistant: header button opens the panel (docked beside the page on wide windows, full screen on a phone). With no key it shows setup; "Save and start" checks the key. Ask, stop, retry, new chat, copy. "Review my return" on Overview and the "?" on each Return boxes row ask for you. Settings: provider, key (replace/remove), model, quick/thorough, "Include my figures". Wrong key shows a plain message with "Open Settings".

Re-test the assistant without real keys: `node scripts/mock-ai.mjs` (stand-in OpenAI and Gemini on port 9911), then start the app with `OPENAI_BASE_URL=http://127.0.0.1:9911/v1 GEMINI_BASE_URL=http://127.0.0.1:9911`. Keys containing "bad" or "broke", and models containing "nope", "cut", "midfail", "slow" or "noreason", trigger the matching error paths.

10. Two devices: change a figure on one, then on a stale second one -> "changed on another device" banner with "Load the latest"; nothing is overwritten.

Automated run of all of the above: `node scripts/qa-flows.mjs <base url> <width> [php|node|nas]`.
- NAS build: `nas/build.sh`, serve `nas/out` with `php -S 127.0.0.1:5071` (env `TAXDESK_OPENAI_BASE=http://127.0.0.1:9911/v1 TAXDESK_GEMINI_BASE=http://127.0.0.1:9911`, mock AI running), then `node scripts/qa-flows.mjs http://127.0.0.1:5071/taxdesk/ 1280` and again with `390`. Start from an empty `data/` folder.
- Built-in server: `node scripts/qa-flows.mjs http://127.0.0.1:<port>/ 1280 node` with an empty `DATA_DIR`.
- The copy on the real NAS (from a computer on the home network, empty `data/` folder): `QA_CHANNEL=chrome node scripts/qa-flows.mjs http://<NAS address>/taxdesk/ 1280 nas`. It uses made-up AI keys against the real providers and removes them again. `api.php?p=about/stream` shows whether the web server passes answers on as they are written.
