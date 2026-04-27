#!/usr/bin/env node
// Capture the float-text and confetti effects mid-flight.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const URL = process.env.URL || "http://localhost:5173";
const OUT_DIR = "f:/tmp/vibescraper-effects";
mkdirSync(OUT_DIR, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 2,
});
const page = await ctx.newPage();

await page.goto(URL, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
await page.getByRole("button", { name: /Neuer Tower/ }).click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: /^starten$/i }).click();
await page.waitForTimeout(1500);

const viewport = page.viewportSize();
const cx = viewport.width / 2;

// Select a Büro and place one — capture 250 ms later to see the "-$100k" float.
await page.getByRole("button", { name: /Büro/ }).first().click();
await page.waitForTimeout(120);
await page.mouse.click(cx - 50, viewport.height * 0.7);
await page.waitForTimeout(180);
await page.screenshot({ path: `${OUT_DIR}/01-place-cost.png` });

// Wait for the "+rent" cue that follows 260ms later
await page.waitForTimeout(220);
await page.screenshot({ path: `${OUT_DIR}/02-place-rent.png` });

// Place more Büros fast to potentially trigger a quest
for (let i = 0; i < 2; i++) {
  await page.mouse.click(cx - 50 + (i + 1) * 72, viewport.height * 0.7);
  await page.waitForTimeout(200);
}
// Completing quest ("3 Büros") should fire confetti and a toast
await page.waitForTimeout(350);
await page.screenshot({ path: `${OUT_DIR}/03-quest-confetti.png` });

await browser.close();
console.log(`saved 3 screenshots to ${OUT_DIR}`);
