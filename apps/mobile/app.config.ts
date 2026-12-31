import type { ExpoConfig } from "expo/config";

/** The server the app talks to. A build for testing may name another one, also without HTTPS. */
const server = process.env.DOKAN_SERVER ?? "https://khatapati.floeb.com";
/**
 * "play" builds the app for Google Play. It has an ID of its own, which Play fixes for good at the first upload. Play's rules
 * also forbid it to bring its own updates, and to open the website, where plans are sold.
 */
const play = process.env.DOKAN_STORE === "play";
/** Raise it for every APK that is given out, together with "mobile.version" in apps/api/config/dokanos.php. */
const build = 7;

const config: ExpoConfig = {
  name: "Khatapati",
  slug: "dokanos",
  version: "1.6.0",
  orientation: "default",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  platforms: ["android", "web"],
  extra: { server, build, play },
  android: {
    // The APK from the website keeps its first ID, because phones install an update only over the same one.
    package: play ? "com.floeb.khatapati" : "com.floeb.dokanos.app",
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
    // Android's own picture chooser. It needs no permission, and the picture of the camera is not used.
    ["expo-image-picker", { cameraPermission: "বারকোড স্ক্যান করতে ক্যামেরা লাগে।", microphonePermission: false }],
    ["expo-splash-screen", { image: "./assets/icon.png", imageWidth: 220, backgroundColor: "#ffffff" }],
    ["expo-build-properties", {
      android: {
        minSdkVersion: 26,
        enableMinifyInReleaseBuilds: true,
        enableShrinkResourcesInReleaseBuilds: true,
        // Compressed libraries make the APK much smaller, which matters on mobile data. Play compresses the download by itself.
        useLegacyPackaging: !play,
        usesCleartextTraffic: server.startsWith("http://"),
      },
    }],
  ],
};
export default config;
