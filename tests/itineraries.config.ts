import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";

export default defineConfig({
  testMatch: ["itineraries.spec.ts", "itinerary-community.spec.ts"],
  use: { baseURL: "http://127.0.0.1:5191", launchOptions: { executablePath: process.env.CHROMIUM_PATH } },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } },
    { name: "mobile", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    command: "npm run dev -- --host 127.0.0.1 --port 5191 --strictPort",
    url: "http://127.0.0.1:5191",
    reuseExistingServer: !process.env.CI,
    env: { VITE_SUPABASE_URL: "https://itineraries.invalid", VITE_SUPABASE_PUBLISHABLE_KEY: "synthetic-anon-key", VITE_STRAPI_URL: "" },
  },
});
