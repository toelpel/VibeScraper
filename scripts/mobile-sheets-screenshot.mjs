// Capture mobile screenshots of each opened bottom-sheet, so we can review
// the new chrome end-to-end. Assumes the dev server + API are running.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const OUT = resolve("f:/tmp/mobile-shots/sheets");
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 393, height: 852 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; SM-S921U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
});
const page = await ctx.newPage();
await page.goto("http://localhost:5173/", { waitUntil: "networkidle" });

// Enter game.
await page.getByRole("button", { name: /neuer tower/i }).first().click({ force: true });
await page.waitForTimeout(800);
await page.getByRole("button", { name: /^starten$/i }).first().click({ force: true });
const understood = page.getByRole("button", { name: /verstanden/i });
for (let i = 0; i < 12 && (await understood.count()) === 0; i++) await page.waitForTimeout(250);
if (await understood.count()) await understood.first().click({ force: true });
await page.waitForSelector(".mobile-nav", { timeout: 5000 });

// Dismiss tutorial first so it doesn't block the sheets.
const skipTut = page.getByRole("button", { name: /tutorial überspringen/i });
if (await skipTut.count()) await skipTut.first().click({ force: true });
await page.waitForTimeout(500);

const sheets = ["build", "people", "quests", "tech", "more"];
const labelMap = { build: /bauen/i, people: /menschen/i, quests: /ziele/i, tech: /tech/i, more: /mehr/i };
for (const s of sheets) {
  // Switch to the next sheet: setMobileTab swaps when the target differs,
  // so we don't need an explicit close. But we DO need the prior sheet's
  // leave animation to finish first so the screenshot captures only the
  // new one. Sheet leave is 320ms; pad to 600ms.
  await page.locator(".mobile-nav__btn", { hasText: labelMap[s] }).click({ force: true });
  await page.waitForTimeout(700);
  await page.waitForSelector(".mobile-sheet__panel", { timeout: 3000 });
  await page.waitForTimeout(400); // let slide-up + sheet content settle
  await page.screenshot({ path: resolve(OUT, `sheet-${s}.png`) });
  console.log(`saved sheet-${s}.png`);
}

await browser.close();
console.log("Sheets in:", OUT);
