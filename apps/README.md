# Khatapati

Called DokanOS until 24 December 2026. Commands, configuration keys, the database, browser storage, the backup header and both Android application IDs
keep that first name on purpose: changing them would lose data on phones, old backups or app updates. People never see it.

Bangla-first shop management for small retailers in Bangladesh: sales, Baki, stock, purchases, expenses and profit.
Many shops share one installation, and each shop sees only its own records.

| Folder | What it is |
|---|---|
| `api` | Laravel 13 REST API (`/api/v1`) on PostgreSQL. It also serves the built interface. |
| `web` | Next.js 16 interface, exported as static files into `api/public/app`. Installable, and sells without internet. |
| `android` | [Android app](android/README.md): opens the installed interface full screen. Built in CI. |
| `mobile` | [Native Android app](mobile/README.md) for selling, Baki and stock, in React Native. It will replace `android`. |
| `docs` | [Offline sales: the sync protocol](docs/offline-sync.md), [backup, restore and starting again](docs/backup.md) |

## Run it locally

Needs PHP 8.3+ with `pdo_pgsql`, Composer, Node 22 and PostgreSQL. The database role must **not** be a superuser, because superusers skip row-level security.

```bash
psql -U postgres -c "CREATE ROLE dokanos LOGIN PASSWORD 'choose-one'" -c "CREATE DATABASE dokanos OWNER dokanos"

cd apps/api
composer install
cp .env.example .env            # then set DB_PASSWORD
php artisan key:generate
php artisan migrate

cd ../web
npm ci
npm run deploy:local            # builds and copies into apps/api/public/app

cd ../api && php artisan serve  # open http://localhost:8000
```

With `OTP_DRIVER=log`, sign-up codes are written to `apps/api/storage/logs/laravel.log`.
For interface work, run `npm run dev` in `apps/web` next to `php artisan serve` and open http://localhost:3000.

`php artisan dokanos:demo 01XXXXXXXXX` adds an example shop with a month of trade to an existing account. It is refused in production.

## Tests

| Command | Covers | Needs |
|---|---|---|
| `apps/api: vendor/bin/pest` | Accounting, tenant isolation, permissions, idempotency, parallel sales, returns, cash book, staff, offline sales, import and export, backup, restore and reset, sizes, expiry, serial numbers, instalments, purchase returns, plans and payments, platform panel, SMS, notices, VAT and its forms, branches and transfers, quotations, deliveries, wages, attendance, commission, the assistant | database `dokanos_test` |
| `apps/web: npm test` | Exact money arithmetic, pasted tables, offline stock and sync rules | |
| `apps/mobile: npm test` | The bill, sending waiting sales, numbers and dates. CI also drives the app on an Android emulator | |
| `apps/web: npm run e2e` | A shopkeeper's first day, staff, returns, cash count, sizes, expiry, IMEI, instalments, buying a plan, support, VAT, VAT forms, a second branch, quotation to courier settlement, wages, attendance, commission, backup and reset, ready-made questions, selling without internet and the front page, in a real browser, phone and computer | database `dokanos_e2e` (wiped on each run), a build |

## How the money stays right

- **One writer.** Only `Ledger` posts journal entries and only `Stock` moves stock. A database trigger refuses an unbalanced entry.
- **Nothing is erased.** Journal, stock, payment and sale lines are append-only in the database. Cancelling posts a reversal.
- **A reset erases nothing.** It opens new books and closes the old ones, which can be opened again. See `docs/backup.md`.
- **Exact numbers.** `numeric` columns, `brick/math` on the server and `BigInt` paisa in the browser. No floats.
- **Cost** is moving weighted average, with purchase discounts spread over the items bought.
- **Profit** = net sales − cost of goods − expenses − stock losses. Collecting Baki or buying stock does not change it.
- **Expiry** is tracked per batch. A sale takes the batch that expires first; goods with no date written count as undated until someone writes it.
- **Instalments** split the credit part of one sale into dated parts. They change when money is due, never how much.
- **Goods sent back to a supplier** leave at the landed cost of that purchase and reduce what is owed first.
- **VAT** is inside the selling price. It is posted to its own account as money owed, so it never counts as sales or profit. Each sale line keeps the rate it was sold at.
- **A transfer between branches** leaves one stock and enters the other at the same cost. It is never profit or loss.
- **Money with a courier** (cash on delivery) moves from the customer's Baki to its own account when the parcel is delivered, and to cash or bank when the courier pays. The courier's charge is an expense.
- **Wages** become a cost when they are earned, not when they are paid. An advance is money the employee owes until it is earned.
- **VAT forms** follow the National Board of Revenue's own: every sale of a VAT shop gets a 6.3 invoice, every return or cancelled sale a 6.7 credit note, each product a page in the 6.2.1 register, and bills above two lakh are listed for 6.10. Numbers restart every July, with a series for each branch. The figures for the 9.1 return come from the same records and agree with the VAT account; a test checks this.
  A sale cancelled in the period it was made in is left out of the return, and one cancelled later is a credit note. Stock in the register is valued at book cost, not at the form's own subtraction of sales value, which would mix selling prices with cost. **Let a VAT adviser check the forms before a real shop files with them.**
- **VAT on a purchase** is taken back only for goods the shop sells at 15%, with the supplier's BIN and invoice number, and only if the owner says so. That part is then no cost of the goods. Any other VAT stays in the cost.
- **Commission** is a share of the sale after discounts, returns and VAT, at the rate the seller had on that day. What is due is everything earned so far minus everything written, so a later return or a cancelled sale lowers the next commission by itself.
- **Attendance** never changes a salary on its own. Days marked absent suggest a cut (monthly salary / days in the month, in whole taka) and the owner decides. Unmarked days and leave cost nothing.
- **A quotation** changes no stock and no money until it is turned into a sale.
- **No duplicates.** Each sale, purchase, payment and expense carries a client ID. Sending it again returns the first record, and the same ID with other content is refused.

## How shops are kept apart

1. `X-Shop-Id` only selects a shop. The server checks the signed-in user's membership on every request.
2. Queries are scoped to the verified shop.
3. PostgreSQL row-level security (`FORCE`) blocks other shops' rows even if a query forgets its scope.
4. Foreign keys include the shop, so a record cannot point into another shop.
5. `X-Branch-Id` selects a branch in the same way. A person tied to one branch cannot select, or read reports of, another. Products, prices, customers and suppliers are shared by all branches; stock, the cash box, sales and expenses belong to one.

The platform panel at `/admin` has its own accounts, sign-in and guard. A shop account cannot open it. Its requests can read bills,
support questions, SMS counts and notices of every shop, and row-level security still hides all sales, stock and Baki from them.
What staff do there is written to an append-only log. There is no two-factor sign-in yet, so also limit `/admin` by IP address or a VPN on a real server.

## Plans, payments and SMS

- **A plan that ends never locks a shop.** Selling, Baki and old records keep working. Only adding products or staff beyond the free limits is refused, with `402 plan_limit`.
- A person's first shop gets a 14-day trial, and an ended plan keeps working for 7 more days. Changing plan turns the unused value into days.
- **A payment counts only after this server has checked it.** With SSLCommerz that is its validation API; the browser's return is only a hint. A wrong amount or a risky card waits for a person.
  Without a gateway, the shop sends money to the bKash or Nagad number from the panel's settings and types the transaction ID, and staff confirm it. One ID pays once.
- **The panel's first page** shows income against the same days of last month, what waits for staff, and which shops to call: a plan or trial about to end, or a shop not opened for a week. `PlatformFigures` holds the rules. `shop_days` keeps one row for each day a shop was opened, and nothing of what it did.
- Prices, limits, numbers and the support phone are changed in the panel, not in code.
- **SMS** are counted against the plan. When a provider gives no clear answer, the message is shown as "not sure" and is not sent again by itself.
- **The SMS account** (BulkSMSBD or sms.net.bd) is typed in the panel under settings. The key is stored encrypted, is never shown again and is not logged. From then on sign-up and
  password codes go by SMS, also with `OTP_DRIVER=screen`. The panel shows the balance, sends a test message and explains the provider's refusal. BulkSMSBD refuses servers that are not on its IP white list (code 1032) and wants codes worded as "Your Khatapati OTP is …".
- Automatic reminders go out once on the promised day, when the owner has switched them on and the plan includes them.

## Questions about the shop (the assistant)

- **Ready-made questions** are answered by this server from the shop's own records. They use no AI, cost nothing and need no key.
- **Free questions in Bangla** go to Claude through Anthropic's API, and work only when `ANTHROPIC_API_KEY` is set and the owner has switched them on for the shop. The model may only call the read-only lookups in `ShopFacts`, each checked against the permissions of the person who asks. It has no way to write anything.
- The loop runs in this application rather than on a hosted agent service, so shop records leave the server only as the answers to those lookups. Customers' names and amounts due are among them; phone numbers are not looked up.
- Every free question counts against the plan and costs the platform money. Check the limits in the panel against real use before launch.
- The default model, Claude Opus 5.6, needs 30-day data retention at Anthropic. Say so in the privacy terms. A question the model declines is retried on Anthropic's fallback model.
- It has not been tried with a real key yet; the tests use recorded forms of the documented answers.

## The front page

- `/` shows the front page to a visitor and the shop to its people (`web/components/home-gate.tsx`). The installed app and a browser that had a shop open skip it. `/welcome` always shows it.
- Its words, in Bangla and English, are in `web/components/landing/copy.ts`. Prices, limits, trial days and the support phone come from `GET /api/v1/plans`, so a change in the panel shows there at once.
- The figures of "one day in the shop" add up. `day.tsx` says how; change one and check the others.
- Search engines may list it only when `APP_ENV=production`. Set `NEXT_PUBLIC_SITE_URL` when building for the final domain.
- The two pictures in `web/public/landing` are real screens of the example shop.

## How it looks

- **Frosted glass in daylight.** `glass` and `panel` in `web/app/globals.css`. Orange is for what can be pressed. An awning over every page was tried and taken away at the owner's wish; it stays in the logo only.
- `glass` blurs what is behind it, so it is only for the few things with something behind them: the bars, the menu, the bill. A list or form of a page is a `panel`, which is only see-through and costs nothing to draw.
- A device with 2 GB of memory or less, and anyone who asked for less transparency, gets the same shapes without the blur.
- The people on the front page (`web/public/landing`) are made pictures, not customers. Only the screens in them are real: a screenshot of the example shop is set into each display. Retake them when the look of the shop pages changes.
- Paper stays paper: receipts, invoices and labels are plain white in both themes and in print.

## Decisions that differ from the first plan

- **Static export served by Laravel, on one hostname.** One server process and first-party session cookies. No token is stored in the browser.
- **Own small interface kit on native elements** instead of shadcn/ui, React Hook Form, Zod, Zustand and Recharts. This keeps the download small for low-end phones. The server validates every field.
- **Staff get an account from the owner** with a first password they must replace, so it also works without an SMS provider. A person who already has an account gets an invitation to accept instead.
- **A return is its own document.** It puts goods back at the cost they were sold at and shares the discount, so profit stays right.
- **On a phone it behaves like an app.** A page below the four tabs shows its name and the way back at the top, pages slide, and the save button of a form stays above the keyboard. iPhones get an opening picture (`apps/web/scripts/draw-start.mjs`) and their own barcode reader, fetched on first use because Safari has none. That reader is WebAssembly, so the security policy allows `wasm-unsafe-eval`.
- **The app updates itself.** An open page asks for a new version every 15 minutes, and when it is opened again or the internet returns. It then reloads between pages, or where nothing was tapped or typed, so a bill or a form is never lost. The Android app shows the same pages, so it needs no new APK for this.
- **The shop's logo** is a picture of at most 300 KB in the database, made small by the browser or the app before it is sent. The server takes PNG, JPEG or WebP by content, never SVG. Only members of the shop can read it, devices keep it until logout, and a backup file does not hold it.
- **Getting the app** is offered at the top right of the front page and the shop. An Android phone downloads the APK, an iPhone is shown Add to Home Screen, and a computer shows a QR code drawn in the browser. The installed app hides the offer.
- **An offline sale is never refused for a broken rule.** It is recorded and flagged for the owner.
- **Database queue, cache and sessions** instead of Redis, because the test host has none. Change `QUEUE_CONNECTION` and `CACHE_STORE` to move.
- **PostgreSQL 10 compatible SQL**, because the test host runs 10.23. That version is past end of life, so use a supported version for real shops.

## Deploy

1. Point the site's document root at `apps/api/public`. Nothing above it may be reachable from the web.
2. `composer install --no-dev --optimize-autoloader`
3. Copy the contents of `apps/web/out` to `apps/api/public/app`.
4. Create `.env` on the server, never in Git: `APP_ENV`, `APP_DEBUG=false`, `APP_URL`, `DB_*`, `SANCTUM_STATEFUL_DOMAINS` (the hostname), `SESSION_SECURE_COOKIE=true`, `OTP_DRIVER`.
5. `php artisan key:generate`, once only. Changing the key later signs everyone out, and shops' backup files need the old one in `APP_PREVIOUS_KEYS`.
6. **Back up the database**, then `php artisan migrate --force`.
7. `php artisan config:cache && php artisan route:cache`
8. Add one cron line for the morning round at 9:00 (reminders, plan notices, daily summary): `* * * * * cd /path/to/apps/api && php artisan schedule:run >/dev/null 2>&1`
9. `php artisan dokanos:admin you@example.com` makes an account for the panel at `/admin`. It asks for the password. `--off` switches an account off.
   Without a terminal, `php artisan dokanos:admin-link FILE` writes a one-time link for the first account into a private file. `deploy/cpanel.sh` does this in `~/dokanos-admin-link.txt` until there is an account.
10. Check `/up`, sign in, and make and cancel one small sale. The panel's first page shows what is not connected.

| `.env` | For |
|---|---|
| `SMS_DRIVER=bulksmsbd` with `BULKSMSBD_API_KEY`, `BULKSMSBD_SENDER_ID`, or `smsnetbd` with `SMSNETBD_API_KEY`, `SMSNETBD_SENDER_ID` | SMS, when the account is not typed in the panel's settings. `SMS_DRIVER=log` only writes to the log, for local work |
| `OTP_DAILY_TOTAL` | All codes together in a day (1000), so nobody can empty the SMS account |
| `OTP_DRIVER=sms` | Sign-up codes by that provider |
| `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_SANDBOX`, `BILLING_EMAIL` | Online payment. Sandbox is on until set to `false`. Give SSLCommerz the address `/api/v1/billing/sslcommerz/ipn` |

| `ANTHROPIC_API_KEY`, `ASSISTANT_MODEL` | Free questions to the assistant |
| `ANDROID_APP_ID`, `ANDROID_FINGERPRINTS` | Lets the Android app open without an address bar. See `android/README.md` |

None of these has been tried with a real account yet; the tests use recorded forms of their documented answers.

On a cPanel test host, `deploy/cpanel.sh hostname` does steps 2 to 7. cPanel's Git Version Control runs it through `.cpanel.yml`.
It creates the database and `.env` once, on the server. Shared hosts have too little memory for the Next.js build,
so run `deploy/build-web.sh` after a change in `apps/web` and commit `deploy/web.tar.gz`. The deploy stops if that archive is out of date.
`.cpanel.yml` names the address first and older addresses after it. The old one, `dokanos.floeb.com`, points at the same folder and must keep answering
without a redirect: installed apps call its API, and phones may still hold unsent sales there. Its web pages move by themselves once everything is sent (`apps/web/lib/moved.ts`).

It ends with `php artisan dokanos:check`, which trades for a month in a temporary shop on the server's own database and rolls it all back.
The first account of the site then gets the example shop, once.

`OTP_DRIVER=screen` shows sign-up codes on the page. It is for test sites and is refused when `APP_ENV=production`.
A real launch needs `OTP_DRIVER=sms` and a provider account. Until then production sign-up answers `sms_not_connected`.

**Back up** daily: `pg_dump --format=custom --file=dokanos-$(date +%F).dump dokanos`, kept on another machine.
The app role is subject to row-level security, so dump with a role that can bypass it, and test a restore.

**Roll back:** check out the previous commit, copy its build, run steps 2 and 7. If a migration ran, restore the backup taken in step 6 instead of using `migrate:rollback`, which would drop data.

## Not built yet

Cancelling a purchase (goods can be returned to the supplier), a register of warranty claims, booking parcels
through a courier's API (the courier and tracking number are typed), product images, PDF files (receipts print from the browser),
native `.xlsx` files (CSV and pasting from Excel work), automatic WhatsApp (reminders open the phone's own app with the text ready),
VAT for turnover-tax shops (6.9), supplementary duty, transfer (6.5) and withholding (6.6) papers, filing the return online, a direct bKash gateway, automatic renewal, notices pushed to a closed phone,
and two-factor sign-in for the panel.
