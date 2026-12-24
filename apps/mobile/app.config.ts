import type { ExpoConfig } from "expo/config";

/** The server the app talks to. A build for testing may name another one, also without HTTPS. */
const server = process.env.DOKAN_SERVER ?? "https://khatapati.floeb.com";
/** Raise it for every APK that is given out, together with "mobile.version" in apps/api/config/dokanos.php. */
const build = 3;

const config: ExpoConfig = {
  name: "Khatapati",
  slug: "dokanos",
  version: "1.2.0",
  orientation: "default",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  platforms: ["android", "web"],
  extra: { server, build },
  android: {
    // Its own ID, so it can stand beside the older app until it can do everything that one can.
    package: "com.floeb.dokanos.app",
    versionCode: build,
    adaptiveIcon: { foregroundImage: "./assets/icon.png", backgroundColor: "#ffffff" },
    // Sales and customers stay on the phone. They must not travel in a cloud backup.
    allowBackup: false,
    permissions: ["android.permission.CAMERA", "android.permission.VIBRATE"],
    blockedPermissions: ["android.permission.RECORD_AUDIO", "android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE", "android.permission.SYSTEM_ALERT_WINDOW"],
  },
  web: { bundler: "metro" },
  plugins: [
    "expo-font",
    "expo-sqlite",
    ["expo-secure-store", { configureAndroidBackup: false }],
    ["expo-camera", { recordAudioAndroid: false, cameraPermission: "বারকোড স্ক্যান করতে ক্যামেরা লাগে।" }],
    ["expo-splash-screen", { image: "./assets/icon.png", imageWidth: 220, backgroundColor: "#ffffff" }],
    ["expo-build-properties", {
      android: {
        minSdkVersion: 26,
        enableMinifyInReleaseBuilds: true,
        enableShrinkResourcesInReleaseBuilds: true,
        // Compressed libraries make the download much smaller, which matters on mobile data.
        useLegacyPackaging: true,
        usesCleartextTraffic: server.startsWith("http://"),
      },
    }],
  ],
};
export default config;
