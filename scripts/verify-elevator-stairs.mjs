#!/usr/bin/env node
// Place a column of elevator shafts + a column of stairs to see the new
// service-family sprites. Both are 1-cell starter rooms so they should be
// available from game start.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";

const URL = process.env.DEV_URL ?? "http://localhost:5174";
const OUT = "f:/tmp/elevator_stairs.png";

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
await page.waitForTimeout(500);

const canvas = page.locator("canvas").first();
const box = await canvas.boundingBox();
if (!box) throw new Error("canvas not found");
const groundY = box.y + box.height * 0.58;
const centerX = box.x + box.width * 0.5;

async function pickKind(label) {
  const btn = page.locator(`button[aria-label^="${label}"]`).first();
  if (!(await btn.isVisible().catch(() => false))) return false;
  await btn.click();
  await page.waitForTimeout(300);
  return true;
}

// Place a vertical stack of 5 elevator shafts on x=-100, then 5 stairs on x=+100.
async function placeColumn(label, dx) {
  if (!(await pickKind(label))) {
    console.error(`build-menu missing: ${label}`);
    return;
  }
  // Floors 1..5 above ground
  for (let f = 1; f <= 5; f++) {
    const y = groundY - (f + 0.5) * 36;
    await page.mouse.click(centerX + dx, y);
    await page.waitForTimeout(250);
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
}

await placeColumn("Aufzug", -100);
await placeColumn("Treppe", 100);
await page.waitForTimeout(2500);

// Crop a tall narrow strip showing both columns.
await page.screenshot({
  path: OUT,
  clip: {
    x: Math.max(0, centerX - 200),
    y: Math.max(0, groundY - 6 * 36 - 20),
    width: 400,
    height: 6 * 36 + 50,
  },
});
await browser.close();
console.log("wrote", OUT);
