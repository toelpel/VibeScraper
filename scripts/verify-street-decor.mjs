#!/usr/bin/env node
// Visual verification for the new sprite-based street decor (trees, lamps,
// bus stops, animated pedestrians, parked vehicles). Captures a wide
// canvas band that covers both the street row and the sidewalk.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";

const URL = process.env.DEV_URL ?? "http://localhost:5175";
const OUT = process.env.OUT ?? "f:/tmp/street_decor.png";

mkdirSync(dirname(OUT), { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 1,
});
const page = await ctx.newPage();

await page.goto(URL, { waitUntil: "networkidle", timeout: 15_000 });
await page.waitForTimeout(1200);

await page.locator('button:has-text("Neuer Tower")').first().click();
await page.waitForTimeout(800);
// "STARTEN" button is uppercase in the modal; case-insensitive match.
const startBtn = page.locator('button', { hasText: /^starten$/i }).first();
await startBtn.click({ timeout: 3000 });
await page.waitForTimeout(2500);

for (const txt of ["verstanden", "weiter", "schliessen", "schließen", "Überspringen"]) {
  const btn = page.locator(`button:has-text("${txt}")`).first();
  for (let i = 0; i < 5; i++) {
    if (!(await btn.isVisible().catch(() => false))) break;
    await btn.click({ timeout: 1000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
}

// Close any leftover modal/build menu so they don't cover the canvas.
await page.keyboard.press("Escape");
await page.waitForTimeout(300);
await page.keyboard.press("Escape");
await page.waitForTimeout(300);

// Wait LONG so the 35+ decor PNGs (incl 20 animation frames) finish
// loading and the warm-up redraw fires. Pedestrian walkers also need
// time to spawn after textures land.
await page.waitForTimeout(20000);

const canvas = page.locator("canvas").first();
const box = await canvas.boundingBox();
if (!box) throw new Error("canvas not found");

// Crop the bottom 40% so we capture parallax + ground + street.
const stripTop = box.y + box.height * 0.60;
await page.screenshot({
  path: OUT,
  clip: {
    x: box.x + 100,
    y: stripTop,
    width: box.width - 480,
    height: box.height * 0.40,
  },
});
console.log("canvas box:", JSON.stringify(box));
await browser.close();
console.log("wrote", OUT);
