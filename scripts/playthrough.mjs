#!/usr/bin/env node
// Automated playthrough: load app, start a new tower, place a few rooms,
// capture screenshots at each meaningful step.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const URL = process.env.URL || "http://localhost:5174";
const OUT_DIR = process.env.OUT_DIR || "f:/tmp/vibescraper-play";

mkdirSync(OUT_DIR, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 2,
});
const page = await ctx.newPage();
page.on("console", (msg) => {
  if (msg.type() === "error") console.error("[err]", msg.text());
});

await page.goto(URL, { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT_DIR}/01-start.png` });

// Click "Neuer Tower"
await page.getByRole("button", { name: /Neuer Tower/ }).click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT_DIR}/02-new-dialog.png` });

// Submit new tower with default values
await page.getByRole("button", { name: /^starten$/i }).click();
await page.waitForTimeout(2000);
await page.screenshot({ path: `${OUT_DIR}/03-game-initial.png` });

// Click "Büro" in the build menu
try {
  await page.getByRole("button", { name: /Büro/ }).first().click({ timeout: 3000 });
} catch (e) {
  console.error("could not click Büro:", e.message);
}
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT_DIR}/04-office-selected.png` });

// Place three offices on floor 1 by clicking canvas at different locations.
// The canvas fills the viewport; we click along floor-1 area.
const viewport = page.viewportSize();
if (viewport) {
  const cx = viewport.width / 2;
  const floor1Y = viewport.height * 0.68;
  for (let i = -1; i <= 1; i++) {
    await page.mouse.click(cx + i * 72, floor1Y);
    await page.waitForTimeout(250);
  }
}
await page.screenshot({ path: `${OUT_DIR}/05-offices-placed.png` });

// Switch to a condo, place a couple
try {
  await page.getByRole("button", { name: /Condo/ }).first().click({ timeout: 3000 });
} catch (e) {
  console.error("could not click Condo:", e.message);
}
if (viewport) {
  const cx = viewport.width / 2;
  const floor2Y = viewport.height * 0.55;
  for (let i = -1; i <= 1; i++) {
    await page.mouse.click(cx + i * 72, floor2Y);
    await page.waitForTimeout(250);
  }
}
await page.screenshot({ path: `${OUT_DIR}/06-condos-placed.png` });

// Let the clock run for a couple seconds then screenshot
await page.waitForTimeout(3000);
await page.screenshot({ path: `${OUT_DIR}/07-after-time.png` });

await browser.close();
console.log(`screenshots saved to ${OUT_DIR}`);
