# Privacy

Tax Return Desk runs on your own computer or your own server. The developer runs no server for it and receives nothing: no accounts, analytics, adverts or tracking.

## What is kept, and where

| | On your computer (`node standalone.mjs`) | Mac app | NAS version |
|---|---|---|---|
| Your figures and trades | `data/my-return.json` in the app folder | `~/Library/Application Support/Tax Return Desk/data/` | `taxdesk/data/` on your server |
| Assistant settings and API key | `data/assistant-settings.json`, readable only by your user account | Same folder as above; the key is encrypted with the macOS Keychain | `taxdesk/data/` on your server |

On the NAS version the figures and the key are plain text on your server, and the NAS keeps a dated safety copy of your figures for each day you change them. The web server is told not to serve that folder, and the app answers only your home network by default. It has no password: anyone on that network who knows the address can open it, and anyone who can open the server's files can read them.

The figures can include your name, Unique Taxpayer Reference, National Insurance number, date of birth, employer names and PAYE references, if you enter them. The same details are printed on any PDF, spreadsheet or backup file you download, so treat those files with care.

## What is sent, and to whom

The app contacts these services directly. Each has its own privacy policy.

| Service | What it receives | When |
|---|---|---|
| Frankfurter (exchange rates) | Currency codes and a date range. No amounts, names or trades | When you import foreign-currency trades and choose daily rates |
| Fontshare and Google Fonts | A request for the font files | When a page loads in the version run with `node standalone.mjs`. The Mac app and the NAS version carry their own fonts and send nothing |
| OpenAI or Google Gemini (optional) | See below | Only when you ask the assistant something |
| GOV.UK and the key pages of OpenAI and Google | Nothing from the app | Only when you click a link |

These services also see your internet address, as any website does. On the NAS version, requests for exchange rates and AI answers come from the NAS, not from your phone or computer.

## If you add an AI key

The assistant receives your question, the earlier messages in that chat, the tax rates for the year and the name of the page you are on.

With "Include my figures" switched on, it also receives a summary worked out by the app: income, tax and pension totals, benefits and expenses for each job, the value of each return box, your expenses-finder answers, and your sales by share or coin name with the gain or loss.

The app removes your name, Unique Taxpayer Reference, National Insurance number, date of birth, employer names, PAYE references and trade notes before anything is sent. Anything you type into the question box is sent as you typed it, so leave personal details out of your questions.

How long the provider keeps this, and whether it is used to improve its models, depends on your plan with them. Without an AI key, nothing is sent to an AI.

## Deleting your data

- Remove a key: Assistant, Settings, Remove.
- Clear your figures: Return boxes, Clear everything.
- On your computer: delete the `data` folder in the app folder.
- Mac app: quit it, then delete `~/Library/Application Support/Tax Return Desk/`.
- NAS: delete the `taxdesk` folder.
- Downloaded PDFs, spreadsheets and backup files stay where you saved them until you delete them.
