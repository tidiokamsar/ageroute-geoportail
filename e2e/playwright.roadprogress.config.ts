import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:5241";
const frontend = path.join(__dirname, "../frontend");
const vite = path.join(frontend, "node_modules/vite/bin/vite.js");

export default defineConfig({
  testDir: path.join(__dirname, "fixtures"),
  testMatch: "roadprogress-navigateur.spec.ts",
  outputDir: path.join(os.tmpdir(), "bdri-roadprogress-recette"),
  reporter: "list",
  workers: 1,
  timeout: 75_000,
  use: {
    baseURL, serviceWorkers: "block", timezoneId: "Africa/Conakry", locale: "fr-FR",
    launchOptions: { executablePath: process.env.ROADPROGRESS_CHROMIUM },
  },
  webServer: {
    command: `node "${vite}" --config "${path.join(__dirname, "vite.roadprogress.config.ts")}"`,
    cwd: frontend,
    url: baseURL,
    timeout: 90_000,
  },
});
