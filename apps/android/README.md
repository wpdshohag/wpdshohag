# Khatapati for Android

A [Trusted Web Activity](https://developer.android.com/develop/ui/views/layout/webapps/trusted-web-activities): the phone's own browser engine shows the
site full screen, with the app's icon, splash screen and shortcuts. There is one interface to maintain, and offline selling, the camera
scanner and printing work as they do in Chrome. The app holds no data and no secrets of its own.

## Build

Needs JDK 17 or newer, Gradle 9.6 or newer and the Android SDK (platform 36). CI builds it on every push; the files are under the run's artifacts.

```bash
cd apps/android
gradle :app:assembleDebug       # an APK to try on a phone
gradle :app:assembleRelease     # the small APK, unsigned
gradle :app:bundleRelease       # the bundle for Google Play
```

The address is `dokanHost` in `gradle.properties`, or `-PdokanHost=example.com`.

## Sign

Set `DOKAN_KEYSTORE` (path), `DOKAN_KEYSTORE_PASSWORD`, `DOKAN_KEY_ALIAS` and `DOKAN_KEY_PASSWORD` before `bundleRelease`. Without them the bundle is
unsigned. **The key belongs to the owner of the app.** Never commit it, and keep a copy in a safe place.

The app opens without an address bar only when the site names its key:

1. Read the SHA-256 fingerprint: `keytool -list -v -keystore FILE`. With Play App Signing, copy it from Play Console > App integrity.
2. Put it in `ANDROID_FINGERPRINTS` in the API's `.env`. Several are separated by commas.
3. Run `php artisan config:cache` and open `https://HOST/.well-known/assetlinks.json` to check.

CI makes a new debug key for each run, so its APK shows the address bar. That is expected. To update an installed debug app, remove it first.

## The test APK

`test-key.sha256` is the fingerprint of the key that signs the APK given out for `khatapati.floeb.com`. The key itself is with the owner, outside this repository.
`deploy/cpanel.sh` puts the fingerprint into `.env`, so that APK opens full screen there. Google Play gets its own key.

Put the label `apk` on a pull request, and CI also leaves the unsigned APK on a draft release. Then:

```bash
apksigner sign --ks FILE.p12 --ks-key-alias dokanos --out ../../deploy/khatapati.apk app-release-unsigned.apk
```

`deploy/cpanel.sh` serves `deploy/khatapati.apk` as `/khatapati.apk`. Raise `dokanVersionCode` each time, or phones will not update.

## Before Google Play

- `dokanAppId` can never change after the first upload. It is `com.floeb.dokanos` until a final domain is chosen.
- Raise `dokanVersionCode` for every upload.
- Plans are sold inside the interface. Check Google Play's payments policy for digital subscriptions first; the app may need Play billing or no purchase screen.
- A privacy policy page and a Play Console account are needed.
