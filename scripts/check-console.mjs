#!/usr/bin/env node
import { chromium } from "playwright";

const URL = process.env.DEV_URL ?? "http://localhost:5175";

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const page = await ctx.newPage();

const errors = [];
page.on("console", (m) => {
  const t = m.type();
  // Capture everything except the noisy WebGL ReadPixels warning
  const text = m.text();
  if (text.includes("GPU stall due to ReadPixels")) return;
  errors.push(`[${t}] ${text}`);
});
page.on("pageerror", (e) => errors.push(`[pageerror] ${e.message}\n${e.stack ?? ""}`));

await page.goto(URL, { waitUntil: "networkidle", timeout: 15_000 });
await page.waitForTimeout(1000);
await page.locator('button:has-text("Neuer Tower")').first().click();
await page.waitForTimeout(400);
await page.locator('button:has-text("starten")').first().click();
await page.waitForTimeout(3500);

console.log("--- console output ---");
for (const e of errors) console.log(e);
console.log("--- end ---");
await browser.close();
