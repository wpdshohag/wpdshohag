# Khatapati mobile app

A native Android app for the counter: selling, Baki, stock and today's figures. React Native 0.88 with Expo SDK 58.
iPhone is not built now. Nothing in the code stands in its way, but it has never been tried there.

## What it does, and what it does not

In the app: sign-in, sign-up and deleting the account, the shop's profile and logo, today's figures, selling with the camera or a Bluetooth scanner, payment and Baki, receipt (print, PDF, share),
returns and cancelling, customers and collections, products, stock counts, branches, dark theme, Bangla and English.

Only on the website: purchases, suppliers, expenses, cash book, reports, staff, sizes, expiry dates, turning serial numbers on, instalment plans. The app says so and links there.

## Decisions

- **Shared rules.** Money arithmetic, texts, types and the offline rules are imported from `apps/web/lib` as `@web/*`, so both count the same way.
  A file used here must not touch the browser's `window`, `document` or `Intl`.
- **Sign-in.** The app sends `device` with login and gets a Sanctum token, kept in Android's Keystore through `expo-secure-store`. Changing the password ends every other token.
- **Offline.** Same protocol as the website: [offline-sync.md](../docs/offline-sync.md). Copies and unsent sales are in SQLite in the app's private folder, which Android does not back up.
  Someone with unsent sales cannot sign out.
- **Numbers and dates** are written by `src/format.ts`, because Android's own formatting differs from phone to phone. A test compares it with the browser's.
- **Look.** The same as the website's ([How it looks](../README.md)): `src/theme.tsx` holds the values of `globals.css`, `src/glass.tsx` the floor and the frosted glass, `src/frame.tsx`
  the bars over every screen. What a bar blurs stands in `Behind`, never the glass itself. Android 11 and older, and phones with 3 GB of memory or less, get the same shapes without the blur.
- **No `android/` folder is committed.** `app.config.ts` is the source, and `expo prebuild` writes the folder.
- **Two copies, two application IDs.** The APK from the website is `com.floeb.dokanos.app`. With `DOKAN_STORE=play` the build is `com.floeb.khatapati`, for Google Play.
  Play signs with a key of its own, so its copy could never update the website's one anyway. Play's rules also forbid an app to bring its own updates or to lead people
  to a page where plans are sold, so that copy has neither the update notice nor the link to the website. It names the address as plain text.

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

## Sign in with Google

`modules/google-sign-in` opens Google's account window (Android Credential Manager) and returns an ID token. The server checks it (`GoogleSignIn`), so there is no secret
in the app. The button shows once `/admin/settings` holds the **web** client ID and the tick for the app. In the same Google Cloud project, each copy of the app needs
an Android client ID of its own, by package and SHA-1, or Google refuses it:

| Copy | Package | SHA-1 |
| --- | --- | --- |
| Website APK | `com.floeb.dokanos.app` | of the owner's APK key |
| Play, before upload (a test on your own phone) | `com.floeb.khatapati` | of the upload key |
| Play, as phones get it | `com.floeb.khatapati` | Play Console > Test and release > App integrity > App signing key |

## Give out a new APK

1. Raise `build` in `app.config.ts` and `mobile.version` in `apps/api/config/dokanos.php` together. Phones then offer the update by themselves.
2. Put the label `apk` on the pull request. CI leaves `phone.apk` on a draft release.
3. Expo signs it with a key everyone has. Sign it again with the owner's key, which is never in this repository:
   `apksigner sign --ks FILE.p12 --ks-key-alias dokanos --out ../../deploy/dokanos-app.apk phone.apk`
4. `deploy/cpanel.sh` serves `deploy/dokanos-app.apk` as `/dokanos-app.apk`.

## Send a new version to Google Play

1. Raise `build` (and `version`) in `app.config.ts`. Play refuses a number it has seen.
2. Put the label `apk` on the pull request. CI leaves `play.aab` on the draft release, signed with the public debug key.
3. Take that signature off and sign with the owner's upload key, which is never in this repository:
   `zip -d play.aab 'META-INF/*.SF' 'META-INF/*.RSA' 'META-INF/MANIFEST.MF'`, then
   `jarsigner -keystore FILE.p12 -storetype PKCS12 -digestalg SHA-256 -sigalg SHA256withRSA play.aab khatapati`
4. Upload it in Play Console. Google then signs what phones get with its own key (Play App Signing).

Before the first upload, and whenever the app starts to collect or send something new, check that three things still agree: `apps/web/app/privacy/policy.ts`,
the Data safety form in Play Console, and what the app does. The barcode scanner (Google's ML Kit) sends Google technical data of its own;
both name it, and Google lists it at https://developers.google.com/ml-kit/android-data-disclosure. Google signs in with the account that `php artisan dokanos:review-account` makes;
its password is in `~/khatapati-play-review.txt` on the server. `POST /auth/delete` waits 14 days, and `dokanos:daily` then deletes (`AccountEraser`).
