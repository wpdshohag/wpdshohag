# Offline sales: the sync protocol

What a till may do without internet, what is kept on the device, and how a sale reaches the server exactly once.
Code: `web/lib/offline/` (device), `api/app/Services/SaleService.php` (server), `web/scripts/sw-template.js` (pages).

## Scope

Only **selling** works offline, including Baki sales, open-amount lines and a new customer with a mobile number.
Returns, cancellations, purchases, expenses, payments and stock counts need the server, because each depends on balances another
person may be changing.

## What is on the device

IndexedDB database `dokanos`. The native app (`apps/mobile`) keeps the same three kinds in SQLite, in its private folder, plus the unfinished bill,
and follows the same rules below:

| Store | Holds | Removed |
|---|---|---|
| `me` | who is signed in and their shops | on logout |
| `snapshots` | products, customers, categories, names of sellers who earn a commission and shop details, one per `user:shop`, or `user:shop:branch` when a shop has several | on logout, or when another person signs in |
| `queue` | sales by `client_id`: exact request body, the receipt to show, state | synced ones after 24 hours; unsent ones only by the person |

- Buying prices are stripped before saving. The server decides which customers and balances a role may copy.
- The copy is refreshed when it is older than 30 minutes and the app is online.
- Logout is blocked while the person has unsent or refused sales on the device.
- The data is protected by the phone's own lock. It is not encrypted by us: a key kept beside the data would add nothing.

The service worker keeps pages and scripts only. It never answers a request to `/api`.

## Life of a sale

```
finish sale ── POST /sales (12 s limit) ── answer ───────────── normal sale or refusal
                    │ no answer
                    ▼
          queue: pending ── sync ── 2xx ──────────────────────── synced (gets its S- number)
                    ▲          ├─ no network, 5xx, 401, 408, 419, 429 ─ stays pending
                    │          └─ any other refusal ─────────── failed ── person retries or removes
                    └──────────────── retry ────────────────────┘
```

1. The till creates `client_id` (UUID) when the bill is opened, before anything is sent.
2. If the first POST gets no answer, nobody knows whether it arrived. The same body with the **same `client_id`** is queued,
   now with `offline: true` and `sold_at`. The two flags are left out of the server's content comparison, so if the first attempt
   did arrive, the second returns that sale.
3. Until it is synced, the receipt shows a temporary `OFF-` number and says so.
4. Queued sales go one at a time, oldest first: every 30 seconds, when the connection returns, and when the app is opened again.
   A Web Lock lets only one tab send. If the lock is missing, the server's unique key still prevents duplicates.
5. Each queued sale keeps the branch it was made in and is sent with that `X-Branch-Id`, whichever branch is open now.
6. Before sending, `GET /auth/me` must name the person who made the sales. Nobody's sales are posted under another name.

## What the server does

`(tenant_id, client_id)` is unique. The same ID with the same content returns the first record. The same ID with other content is refused.

An offline sale **has already happened**: goods and money changed hands. The server therefore records it as it was, in one transaction with
stock, ledger and payments, and keeps what does not fit as `flags`. It never edits another record to make it fit.

| Flag | Meaning | What happened to the books |
|---|---|---|
| `price_changed` | the price was changed before the sale arrived | the price really charged is used |
| `insufficient_stock` | more sold than the books held | stock goes below zero until someone counts it |
| `product_unavailable` | the product was removed meanwhile | sold and costed as usual |
| `discount_over_limit` | above the cashier's limit | the discount given is used |
| `credit_limit_exceeded` | the customer is over their Baki limit | the due is recorded |
| `only_expired_left` | the rest of the goods had passed their expiry date | sold and costed as usual, taken from the expired batch |
| `serials_required` | not every piece had its IMEI or serial number | sold as usual; the numbers that were given are kept |
| `serial_unavailable` | the number was already sold or sent back | the sale is recorded; the number stays with its first owner |
| `cash_counted` | the cash box was counted after the sale, before it arrived | the count is kept; the difference needs explaining |
| `wrong_clock` | the device time was impossible or too old | the arrival time is used, the claimed time is kept in the flag |

Flagged sales appear on the owner's home page and under Sales > Needs a look. Reviewing one records who looked; it changes no figure.
Corrections are made with the usual returns, cancellation or stock count.

A sale made before the shop was reset or restored goes into the books it was made in, although those are closed by then.

Still refused, and shown as **failed** on the device: missing permission, a removed customer, or invalid data. The person sees the reason and can
retry after it is fixed. Removing a refused sale asks for confirmation and only deletes the device's copy.

## Known limits

- VAT is worked out by the server, so a receipt shows its VAT line only after the sale has been sent.
- Two offline tills can sell the same last item. Both sales are recorded and flagged.
- iPhones may clear a site's storage after weeks without use. Installing the app and syncing daily avoids this. We ask the browser for
  persistent storage, and it may say no.
- A person must have signed in online on that device once before it works offline.

Tests: `api/tests/Feature/OfflineTest.php`, `web/lib/offline/local.test.ts`, `web/e2e/offline.spec.ts`.
