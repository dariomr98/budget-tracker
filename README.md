# Auren

Auren is a personal budget tracker that runs as a static web app on GitHub Pages and keeps its data in a **Google Sheet in your own Google account**. It works on desktop and phone, can be installed to the home screen, and keeps working offline.

**Live app:** https://dariomr98.github.io/budget-tracker/

This repository contains **code only**. It holds no financial data, exports, backups, tokens or secrets, and must never hold any.

## Navigation

The bottom bar has three buttons on phone and desktop: **Inicio** (Dashboard), **Agregar** (Add Expense) and **Más** (Home, Add and More in English). Más opens a two-column menu: Gastos (Expenses), Presupuesto (Budget), Metas y fondos, Ingresos (Income), Tarjetas (Cards), Foto del mes (close a month and compare months), Simuladores (Pago de tarjeta and Simulador de compras) and Respaldo (Backup). Each of these screens has a **‹ Más** button to go back. The Dashboard shows a summary of the month's photo with a link to Foto del mes.

## Language (Español / English)

Más → **Preferencias** → **Idioma** switches the whole interface between Español and English. The app redraws in the new language right away, without reloading.

- **Default:** Español.
- **Where it is saved:** only on this device, in `localStorage` (key `bt.lang`). It is a display preference: it is not written to the Google Sheet, and it does not count as a pending change.
- **Dates and months:** they follow the language. In Español a date reads "5 dic 2026" and a month "diciembre de 2026"; in English "Dec 5, 2026" and "December 2026". Amounts stay in pesos with the same format in both languages, for example "$1,234.56". The app shows no day-of-week names today; if it ever does, they will follow the language through the same formatter. The browser draws date pickers in the device's own language.
- **What does not change:** everything you wrote or stored stays exactly as it is in the sheet: categories, card names, goals and funds, income sources, notes, and the stored values of fields such as the payment method (`Debit Card`, `Credit Card`…), frequency, `Yes`/`No` and `Counted`/`Excluded`. Only the labels shown for them are translated. The sheet name and its tab and column names never change, so the Respaldo screen shows the tab names (`Expenses`, `Cards`…) as they appear in the sheet.
- **Where the text lives:** every visible string is in one dictionary in `index.html` (`const I18N = { es: {…}, en: {…} }`, between the `I18N:BEGIN` and `I18N:END` markers), with the same keys in both languages. The code uses `t('key')`, `tn('key', n)` for singular and plural, and `lbl(group, value)` for labels of stored values. To add a text, add its key to **both** `es` and `en`; the tests fail if a key is missing in either language or if the code uses a key that doesn't exist.

## How it works

- **Sign-in:** Google Identity Services with the minimal scope `https://www.googleapis.com/auth/drive.file`. The app can only see files it created itself.
- **Storage:** On first sign-in the app creates a spreadsheet named **"Budget Tracker"** (the spreadsheet keeps this name; only the app is called Auren) with the tabs `Expenses`, `Categories`, `Budget`, `Income`, `Cards` and `ImportLog`, and remembers its ID in `localStorage`. On another device, it finds the same spreadsheet in your Drive.
- **Irregular income:** A seventh tab, `IrregularIncome` (`id, date, source, amount, notes`), stores actual irregular payments recorded on the Income screen. It has no estimates; each record counts in the month of its date. Existing sheets get this tab added automatically on the next sync, and no other tab is changed.
- **Foto del mes:** An eighth tab, `MonthSnapshots`, stores one row per closed month (`month, closed_at, income, income_estimates_excluded, accrued, cash_flow, unallocated, planned_savings, bank_fees, categories, income_items, cards`; the last three are JSON). **Cerrar mes** (in Más → Foto del mes) is available once the month is over and asks for confirmation. The photo uses recorded income only (no estimates), is never recalculated, and shows a warning with **Volver a cerrar** if that month's data change later. **Comparar meses cerrados** (also in Foto del mes) compares two photos; a month without a photo shows "sin cierre". Existing sheets get the tab added automatically on the next sync, and no other tab is changed.
- **Metas y fondos:** Two more tabs. `GoalsFunds` (`id, type, name, target_amount, target_date, frequency, event_amount, notes`) holds goals (`type` goal: target amount and date) and recurring funds (`type` recurring: amount per event, `mensual`/`bimestral`/`anual`, and the first due date; later due dates follow from the payments made). `GoalContributions` (`id, goal_id, date, amount, notes, paid_from`) holds real contributions (`paid_from` no) and expenses paid from a goal or fund (`paid_from` sí, `id` = `pf_` + the expense id). The section is in Más → Metas y fondos: progress bars use real contributions only, and the suggested monthly plan is information only. Contributions subtract from unallocated cash in the month of their date. An expense marked "Pagado desde Fondo" still counts in accrued spending and cash flow, but is not subtracted again from unallocated cash. Paying a fund event starts its next period at $0 and keeps the previous periods in a history. Missing tabs are added on the next sync without touching the others.
- **Pago adelantado (CardPayments):** Tarjetas → **Registrar pago** (card, amount, date, optional notes) records a payment made to a card before its due date. It is stored in an eleventh tab, `CardPayments` (`id, card_id, date, amount, from_prior, from_month, statement_close, statement_balance, notes`), added automatically on the next sync without touching the other tabs. A payment is **not spending**: it never appears in Gastos or in accrued spending. It is applied, oldest first, to what the card owes on the payment date:
  1. the part of the captured statement balance that is not recorded in the app (purchases from before you used the app). It counts as cash out on the payment date only, never as accrued spending. The statement balance and its cutoff are saved with the payment when the payment date is between that statement's close and the card's due date;
  2. recorded purchases on that card (Credit Card, Counted) made on or before the payment date and not yet due, by purchase date.

  **Sin registrar (with or without payments):** for each card with a captured statement balance and due date, the part of the statement with no recorded purchases (statement balance − recorded purchases in that statement, the statement being the latest close on or before the due date) counts as cash out on the due date. The Dashboard cash flow breakdown shows it under the card line as "Sin registrar: $X", and Fechas de pago de tarjetas shows it next to the recorded purchases. It is never accrued spending. A payment covers it first and moves the covered part to the payment date, so it is counted once: paid from December it leaves December unallocated cash unchanged; paid from saldo anterior it raises it. What a payment does not cover stays on the due date. A card with no statement balance or no due date has nothing sin registrar. Example (BBVA ••3845, statement $3,845.00 with $812.47 recorded): before the payment December has $3,032.53 sin registrar on Dec 23; after $5,457.42 on Dec 6 ($4,000.00 saldo anterior + $1,457.42 December) December unallocated cash goes up $2,387.58 (+$4,000.00 saldo anterior, −$1,612.42 of January purchases paid now).

  **Where the money comes from:** each payment is split in two parts, **Desde saldo anterior** (`from_prior`) and **Desde \<month\>** (`from_month`, the month of the payment date). They must add up to the payment to the cent, and the saldo anterior part cannot be more than what is available; otherwise the payment is not saved. Only the month part lowers that month's unallocated cash. The saldo anterior part still counts in cash flow (the money leaves the account), but it is given back to unallocated cash once and shown apart on the Dashboard ("pagado desde saldo anterior va aparte"); a part left over as saldo a favor is never counted.

  **Saldo anterior** is a setting in Más → Preferencias, starting at $4,000.00: money you already had before the month of a payment. Each payment from it lowers what is available (deleting the payment gives it back). It is not spending or income, and it is saved on this device only (`localStorage` key `bt.priorBalance`), not in the Google Sheet. Example: BBVA ••3845, $5,457.42 on Dec 6 = $4,000.00 from saldo anterior + $1,457.42 from December → December unallocated cash goes down $1,457.42, the card is at zero and the saldo anterior is $0.00.

  A purchase covered in full moves its cash date to the payment date. A purchase covered in part is split: the paid part counts on the payment date and the rest keeps its original cash date. The split is calculated, so stored expenses are never rewritten: deleting the payment, or editing a purchase, gives the right dates again. What owes on the card ("Compras registradas sin pagar") goes down with each payment. Anything left over is shown as **Saldo a favor** and is never counted as spending or cash flow. A purchase made on the cutoff day stays in that day's statement (unchanged rule). Each card lists its payments with how they were applied (statement / after the cutoff / saldo a favor) and a button to delete them; a card with payments cannot be deleted. In Gastos, covered purchases show "pagada el …" (or the amount paid, if split).
- **Sync:** The app reads the sheet when it opens and writes on every save. Offline, writes are queued on the device (`localStorage`) and synced when the connection returns. The chip at the top right shows the sync status. Tap it to sign in or retry.
- **Access token:** It is kept only in memory and in the browser tab's `sessionStorage`, and lasts about 1 hour. When it expires, the chip shows "Sign in to sync": tap it to reconnect. Local entries are never lost.
- **Offline shell:** `sw.js` caches the app files only. Google API requests and your data are never cached by the service worker.

### Accrued spending vs. cash flow

| | Based on | Includes | Excludes |
|---|---|---|---|
| Accrued spending | `date` (purchase date) | Counted expenses | Transfers, Credit Card Payments, Bank Fees (shown separately) |
| Cash flow | `cash_date` (money leaves the bank) | Counted expenses, Bank Fees | Transfers, Credit Card Payments |

**Unallocated cash** = income dated in the month − cash flow of the month − planned savings/debt lines (Fondo de Emergencia, Diezmo, Otras Metas de Ahorro, Pagos Extra a Deuda). With Metas y fondos: − real contributions dated in the month + cash flow of the month paid from a goal or fund (already set aside).

Each category has a *type* (editable on the Budget screen): Spending, Bank fee, Transfer, Credit card payment, or Savings/debt plan line. The exclusions follow the type, so renaming a category doesn't break them. Savings lines are budget-only: they are not offered in the Add Expense form.

### Card payment simulator

On Tarjetas (Cards), **Simular pago** opens a calculator for one card (it can be switched in the panel): the amount you will pay and the payment date. It shows the balance left (statement balance − payment, or "sin capturar"), whether the payment covers the minimum and the no-interest payment, and an **estimated** interest = balance left × annual rate ÷ 365 × days from the payment date to the due date ("sin tasa" if the rate is missing). Unallocated cash does not change. The simulator saves nothing: no sheet writes, no localStorage writes, no rows.

### Simulador de compras

Simuladores has two entries: **Pago de tarjeta** (opens the card payment simulator) and **Simulador de compras**. Fields: optional name, price, purchase date and payment method:

- **Contado**: leaves on the purchase date. From **Dinero libre**, unallocated cash drops by the price in that month. **Pagar desde Meta de carro**: unallocated cash does not change (the money was already set aside); it shows the goal's progress before and after the purchase, and warns when the price is more than the goal has. The goal list preselects the goal you chose last time, remembered by its id on this device only (`localStorage` key `bt.buyGoalId`), so renaming the goal or switching the language keeps it. The first time, it preselects the first goal whose name, as you wrote it, is a car word (carro, coche, auto, automóvil or car), in either language; otherwise the first goal.
- **Financiamiento** (down payment, annual rate, months): payment = financed × r ÷ (1 − (1 + r)^−n), r = annual rate ÷ 12, rounded to the cent. Month by month: interest = pending balance × r (rounded), IVA = 16% of it (rounded), next balance = balance − (payment − interest); the last month pays the balance left plus its interest. The down payment leaves on the purchase date, the first payment one month later; each month unallocated cash drops by the payment plus that month's IVA.
- **Tarjeta** (card, months): **MSI** = price ÷ months rounded to the cent, the last payment takes the cents left; or **a meses con la tasa de la tarjeta** = the same month-by-month calculation as financing with the card's rate. Each payment leaves on the card's payment date (the purchase's statement payment date, then the payment day of each following month).

It shows total cost, monthly payment, the unallocated-cash drop by month, whether it fits ("¿cabe?") and the four options side by side. It saves nothing and does not change Gastos.

### Credit card cash dates

For a credit card purchase, the statement closes on `cutoff_day` of the purchase month if the purchase day is on or before `cutoff_day`, otherwise on `cutoff_day` of the next month. The cash date is the first `payment_day` after the close date. Days past the end of a short month fall on its last day. All values come from each card's settings. Changing a card's cutoff or payment day recalculates the cash dates of that card's existing expenses.

## Publish on GitHub Pages

1. Push this repository to `https://github.com/dariomr98/budget-tracker` (public).
2. On GitHub, open the repository → **Settings → Pages**.
3. Under **Build and deployment**, set **Source: Deploy from a branch**, **Branch: `main`**, **Folder: `/ (root)`**, then **Save**.
4. Wait 1–2 minutes, then open https://dariomr98.github.io/budget-tracker/.

There is no build step. To update the app, commit and push. When you ship a change, bump `CACHE` in `sw.js` (for example `budget-tracker-v2`) so installed copies refresh their cached files.

## Google Cloud setup (one time)

In the [Google Cloud Console](https://console.cloud.google.com/), select the project that owns the OAuth client `752389430086-pn61oondfooggopt9eislq6dcujme4lh.apps.googleusercontent.com`:

1. **APIs & Services → Library:** enable **Google Sheets API** and **Google Drive API**. The Drive API lets a second device find the spreadsheet the app created.
2. **APIs & Services → Credentials →** open the OAuth 2.0 Client ID (type *Web application*). Under **Authorized JavaScript origins** add:
   - `https://dariomr98.github.io`

   Only the origin goes here, with no path and no trailing slash. No redirect URI is needed.
3. **OAuth consent screen** (Google Auth Platform → Audience): while the app is in **Testing**, add your own Gmail address under **Test users**. Only the scope `.../auth/drive.file` is needed.
4. Testing-mode consent can expire after 7 days. If Google asks you to sign in again, that's expected. Publishing the consent screen ("In production") avoids it. With only the `drive.file` scope, no verification is required for personal use.

The Client ID is a public identifier and is safe in the code. **Never** add a client secret, API key, access token or service-account file to this repository.

## Install on your phone

- **Android (Chrome):** open the app → menu ⋮ → **Install app** / **Add to Home screen**.
- **iPhone (Safari):** open the app → Share → **Add to Home Screen**.

## Backup

- The Google Sheet *is* the backup, and Google keeps its version history (File → Version history).
- **Backup → Export CSV** downloads every table in one CSV file. **Restore from CSV** replaces the tables found in the file and syncs them to the sheet. Keep exported files private, and never commit them: `.gitignore` blocks `*.csv`.

## Tests

Open `tests.html` (for example https://dariomr98.github.io/budget-tracker/tests.html, or locally with `python3 -m http.server` and http://localhost:8000/tests.html). It loads the app's own functions from `index.html?test` and checks:

- The required card examples (Bancomer Oct 2/Oct 4; Amex Oct 23/Oct 24/Nov 24).
- A cutoff on the 31st in short months, December → January, February (including leap years), and recalculation after a card change.
- MXN and es-MX formatting, and income schedules for every frequency.
- Language: the same keys in Español and English (no empty texts, same `{placeholders}`, plural pairs); every key used in the code exists; Más → Preferencias has the selector, and switching redraws without reloading (bottom bar, Más, Dashboard); the preference is saved in `localStorage` only (no Google calls, nothing pending, data unchanged); categories, card names, goals and notes stay as written; dates, months and money in both languages ("5 dic 2026" / "Dec 5, 2026", "$1,234.56"); unknown languages fall back to Español.
- Pago adelantado: the BBVA ••3845 case (payment of $5,457.42 on Dec 6 = $3,845.00 statement + $1,612.42 after the cutoff, $4,000.00 from saldo anterior + $1,457.42 from December → December has $5,457.42 on Dec 6, January nothing from BBVA, December unallocated cash goes down only $1,457.42, saldo anterior to $0.00, the card at zero, and December + January outflows equal the sum of purchases); the two sources must add up and fit the saldo anterior or nothing is saved; the saldo anterior setting (starts at $4,000.00, saved on the device only); the unrecorded part of a statement paid first; Sin registrar on the due date without payments (no purchases recorded, fully recorded, partly recorded, not captured), covered by a payment from saldo anterior or from December (counted once), partial payments, the BBVA real amounts (+$2,387.58), and the Sin registrar lines on the Dashboard and the due panel in Español and English; the Amex partial payment of $1,000.00 on $2,754.03 ($349.00 split into $230.01 paid on Dec 6 and $118.99 left on Jan 12); a second payment continuing where the first stopped; the excess as saldo a favor and never as spending; what a payment can and cannot cover; payments are not spending (accrued and Gastos unchanged); deleting restores the dates; the same result in Español and English; CSV backup; the Registrar pago dialog (preview, validation, saved row, list, delete) and the new `CardPayments` tab added alone to an existing 10-tab sheet.
- Rules that read stored values give the same result in Español and English: card payments and transfers out of cash flow, bank fees, "Credit Card" cash dates, "Excluded" and essential "Yes"/"No", savings categories, "Pagado desde Fondo" (`paid_from` "sí"), income frequency/variable/active, "sin capturar" at month close, both simulators, advice rules, and the preselected goal (by id, then by the name the user wrote). In English, a new expense still saves the stored values (`Debit Card`, `No`, `Counted`).
- Accrued spending, cash flow, unallocated cash, savings rate, the essential split and 3-month averages.
- Budget colour thresholds, advice rules, sheet row mapping and CSV round trip.
- Simulador de compras: lavadora $12,000 at 6 MSI = $2,000 a month, contado from Meta de carro (no unallocated drop, goal progress goes down, warning when the goal falls short), MSI cents adjustment, carro financing ($300,000, $60,000 down, 48 months, 12% → $6,320.12 and $6,320.14 the last one, $63,365.78 interest, IVA $10,138.53, $373,504.31 total), card with the card's rate, contado, side-by-side comparison, Gastos unchanged and no writes.
- Card payment simulator: full payment, interest by days, below-minimum warning, "sin tasa", "sin capturar", unallocated cash unchanged and no writes.
- Navigation: three-button bar, the eight Más items in order, each section opens and returns to Más, and Budget no longer shows Metas y fondos.
- Metas y fondos: bars from real contributions only, suggested plan across months, unallocated cash per month, "Pagado desde Fondo" and the next fund period.
- Month close (Foto del mes): saved amounts, frozen values, change warning, comparison in pesos and percent, and "sin cierre".

The page shows a pass/fail table and sets the title to `PASS n/n`. Nothing on it talks to Google.

## Security notes

- Cards store only the **last 4 digits**: the form rejects anything else. There are no fields for full card numbers, CLABE, RFC or email.
- Advice is rule-based on your own data and is **not professional financial advice**.
