#!/usr/bin/env node
// Visual check for the new sprite-based street vehicles. Starts a fresh
// tower, dismisses the recovery modal, then waits long enough for the
// vehicle pool to spawn. Crops a wide horizontal strip across the
// street/sidewalk row.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";

const URL = process.env.DEV_URL ?? "http://localhost:5175";
const OUT = "f:/tmp/vehicles_test.png";

mkdirSync(dirname(OUT), { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 1,
});
const page = await ctx.newPage();

await page.goto(URL, { waitUntil: "networkidle", timeout: 15_000 });
await page.waitForTimeout(1000);

await page.locator('button:has-text("Neuer Tower")').first().click();
await page.waitForTimeout(400);
await page.locator('button:has-text("starten")').first().click();
await page.waitForTimeout(2500);

for (const txt of ["verstanden", "weiter", "schliessen", "schließen", "Überspringen"]) {
  const btn = page.locator(`button:has-text("${txt}")`).first();
  for (let i = 0; i < 5; i++) {
    if (!(await btn.isVisible().catch(() => false))) break;
    await btn.click({ timeout: 1000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
}

// Wait for the vehicle pool to populate. Cars spawn at the screen edges
// then drive toward the center, so we need ~5–8 seconds for a clean
// shot of multiple vehicles on screen.
await page.waitForTimeout(8000);

const canvas = page.locator("canvas").first();
const box = await canvas.boundingBox();
if (!box) throw new Error("canvas not found");

// Street row sits at ~58% from the top (groundY) — crop a horizontal
// strip slightly above and below.
const groundY = box.y + box.height * 0.58;
// Cars sit near the bottom of the canvas (75-90% from top). Crop a tight
// horizontal strip there.
const streetTop = box.y + box.height * 0.72;
await page.screenshot({
  path: OUT,
  clip: {
    x: box.x,
    y: streetTop,
    width: box.width - 320,
    height: box.height * 0.18,
  },
});
await browser.close();
console.log("wrote", OUT);
