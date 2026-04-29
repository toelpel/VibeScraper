#!/usr/bin/env node
// Place 8 condos in a row and zoom in to verify the 3-way pickFrom
// (sofa / bed / kitchen) is producing visible variation.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright";

const URL = process.env.DEV_URL ?? "http://localhost:5176";
const OUT = "f:/tmp/condo_modes.png";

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

await page.locator('button[aria-label^="Condo"]').first().click();
await page.waitForTimeout(300);
const floor1Y = groundY - 54;
for (const dx of [-260, -190, -120, -50, 20, 90, 160, 230]) {
  await page.mouse.click(centerX + dx, floor1Y);
  await page.waitForTimeout(280);
}
await page.keyboard.press("Escape");
await page.waitForTimeout(2000);

// Light zoom for readability, full-canvas crop (minus the right-side panels).
await page.mouse.click(centerX, box.y + 80);
for (let i = 0; i < 3; i++) {
  await page.keyboard.press("+");
  await page.waitForTimeout(40);
}
await page.waitForTimeout(2000);
await page.screenshot({
  path: OUT,
  clip: {
    x: box.x,
    y: box.y,
    width: box.width - 320,
    height: box.height,
  },
});
await browser.close();
console.log("wrote", OUT);
