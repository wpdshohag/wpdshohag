# Backup, restore and starting again

Code: `api/app/Services/ShopBooks.php` (which records are open), `api/app/Services/ShopBackup.php` (the file),
`web/components/shop-books.tsx` (Settings > Backup and reset). Owner only. Changing the books asks for the password.

## Nothing is erased

A shop may ask to "delete everything", and financial records may never be deleted. Both hold, because a shop's records live in **books**,
one `tenants` row each:

- **Reset** opens new, empty books and closes the old ones (`archived_at`). All books of a shop share `first_id`.
- **Restore** opens new books, fills them from the file and closes the ones in use. It never merges and never overwrites.
- **Go back** opens closed books again, exactly as they were, and closes the current ones.

| Goes along to the open books | Starts empty |
|---|---|
| settings, branches (reset), staff logins and access, plan, bills, support talks | products, stock, sales, Baki, suppliers, purchases, expenses, cash, wages, attendance, notices, activity |

- VAT paper numbers go on where they were, as long as the BIN is the same. The VAT office must not see one number twice.
- SMS and questions used this month still count against the plan.
- A person who was let go stays out of books that are opened again.
- Closed books answer `409 shop_replaced` with the ID of the open ones, and devices follow by themselves.
  The one thing closed books still accept is a sale made without internet, because it was made in them.
- A shop cannot erase itself. Only the platform's staff can, see below.

## Erasing a shop for good

Code: `api/app/Services/ShopEraser.php`, in the panel at the end of a shop's page. It cannot be undone.

- The shop must be blocked first. Then staff type its name, a reason and their own password. A payment that is not settled stops it.
- Every record of the shop goes, in open and closed books alike: sales, stock, Baki, purchases, wages, VAT papers, SMS, support talks, access.
- What stays: the platform's own paid bills without the shop's name or phone, the log (name of the shop, who, when, why), and people's accounts.
- The append-only triggers let a row go only when `app.erase_shop` names its shop, for that one transaction. Records inside a shop that is kept
  still cannot be removed.
- Copies outside the database are not touched: the server's own backups, and files the shop downloaded.
- **How long the law wants VAT and accounting records kept is not settled here.** Give the shop its backup file before erasing.

## The file

`khatapati-backup-YYYY-MM-DD.json.gz`: gzip, one JSON value per line.

1. `{"dokanos_backup":1,"made_at",…,"schema","shop":{settings},"counts"}`
2. for each table `["table",["column",…]]`, then one list of values per row
3. `{"signature":"…"}`, an HMAC-SHA256 of everything before it

All tables are read as of one moment. The file is **not encrypted** and holds customers' names and phone numbers.
Left out: logins, plan and bills, SMS, support, notices, questions to the assistant.

## Restoring

- A file without this server's signature is refused before anything is written, because rows go straight into the ledger.
  The key is made from `APP_KEY`. **After changing `APP_KEY`, put the old one in `APP_PREVIOUS_KEYS`, or old backups cannot be restored.**
  A backup from one installation cannot be restored on another.
- Everything happens in one transaction. The database checks every foreign key and that every entry balances.
- Every ID changes, so the closed books keep theirs. `client_id` stays, so a repeated request is still recognised.
- Accounts named in the file are kept only when they work in this shop. Anyone else's records are written as the owner who restores.
  A file gives nobody access.
- A file from an older version is accepted; columns it lacks get their default. **A migration that adds a required column without a default,
  or fills a column from others, must also teach `ShopBackup::restore()` to do so.** A new table with `tenant_id` must be added to `TABLES` or
  `LEFT_OUT`; a test fails otherwise.
- Up to 64 MB. `public/.user.ini` raises PHP's upload limit; servers that ignore it need the same in `php.ini`.
  60,000 extra ledger entries (12 MB) took 3 s to write and 30 s to restore on the development machine.

This is the shop's own copy. It does not replace the daily `pg_dump` of the whole server.
