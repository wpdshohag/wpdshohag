import { defineConfig, devices } from "@playwright/test";

const url = "http://127.0.0.1:8100";
const database = process.env.E2E_DB ?? "dokanos_e2e";

/** Runs the built interface on the real API. Build first with `npm run deploy:local`. The test database is wiped. */
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 60_000,
  reporter: "list",
  use: { baseURL: url, locale: "bn-BD", timezoneId: "Asia/Dhaka", trace: "retain-on-failure", actionTimeout: 10_000 },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    { name: "computer", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 768 } } },
  ],
  webServer: {
    command: "php artisan migrate:fresh --force && printf 'Admin\\nadmin-e2e-2026\\nadmin-e2e-2026\\n' | php artisan dokanos:admin admin@example.test && cd public && exec php -S 127.0.0.1:8100 ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php",
    cwd: "../api",
    url: `${url}/up`,
    timeout: 25_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 2000 },
    env: { PHP_CLI_SERVER_WORKERS: "4", DB_DATABASE: database, OTP_DRIVER: "screen", OTP_HOURLY_PER_ADDRESS: "200", SMS_DRIVER: "log", APP_URL: url, SANCTUM_STATEFUL_DOMAINS: "127.0.0.1:8100,dokanos.floeb.com,khatapati.floeb.com" },
  },
});
