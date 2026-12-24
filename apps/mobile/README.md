# Khatapati mobile app

A native Android app for the counter: selling, Baki, stock and today's figures. React Native 0.88 with Expo SDK 58.
iPhone is not built now. Nothing in the code stands in its way, but it has never been tried there.

## What it does, and what it does not

In the app: sign-in and sign-up, today's figures, selling with the camera or a Bluetooth scanner, payment and Baki, receipt (print, PDF, share),
returns and cancelling, customers and collections, products, stock counts, branches, dark theme, Bangla and English.

Only on the website: purchases, suppliers, expenses, cash book, reports, staff, sizes, expiry dates, turning serial numbers on, instalment plans. The app says so and links there.

## Decisions

- **Shared rules.** Money arithmetic, texts, types and the offline rules are imported from `apps/web/lib` as `@web/*`, so both count the same way.
  A file used here must not touch the browser's `window`, `document` or `Intl`.
- **Sign-in.** The app sends `device` with login and gets a Sanctum token, kept in Android's Keystore through `expo-secure-store`. Changing the password ends every other token.
- **Offline.** Same protocol as the website: [offline-sync.md](../docs/offline-sync.md). Copies and unsent sales are in SQLite in the app's private folder, which Android does not back up.
  Someone with unsent sales cannot sign out.
- **Numbers and dates** are written by `src/format.ts`, because Android's own formatting differs from phone to phone. A test compares it with the browser's.
- **No `android/` folder is committed.** `app.config.ts` is the source, and `expo prebuild` writes the folder.
- **Its own application ID**, `com.floeb.dokanos.app`, so it stands beside the older app in `apps/android` until it can replace it.

## Work on it

```bash
cd apps/mobile
npm ci
npm run typecheck && npm test
DOKAN_SERVER=http://localhost:8000 npm run preview   # the screens in a browser; no camera, printing or secure storage
DOKAN_SERVER=http://10.0.2.2:8000 npm run android    # on an emulator; needs the Android SDK and JDK 17
```

`DOKAN_SERVER` is fixed when the app is built. Without it, the app talks to `https://khatapati.floeb.com`.

## Tests

`npm test` covers the bill, sending waiting sales, and numbers and dates. `.github/workflows/mobile.yml` also builds the app and runs `e2e/first-day.yaml`
on an Android emulator against a real API: a cash sale, a receipt, a Baki payment, then a sale in airplane mode that must arrive exactly once.

## Give out a new APK

1. Raise `build` in `app.config.ts` and `mobile.version` in `apps/api/config/dokanos.php` together. Phones then offer the update by themselves.
2. Put the label `apk` on the pull request. CI leaves `phone.apk` on a draft release.
3. Expo signs it with a key everyone has. Sign it again with the owner's key, which is never in this repository:
   `apksigner sign --ks FILE.p12 --ks-key-alias dokanos --out ../../deploy/dokanos-app.apk phone.apk`
4. `deploy/cpanel.sh` serves `deploy/dokanos-app.apk` as `/dokanos-app.apk`.

Google Play needs a key of its own and a check of its rules for selling subscriptions.
