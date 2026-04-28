// Capture mobile-viewport screenshots of the running dev server (must be on
// http://localhost:5173). Used to debug viewport / overflow issues.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const OUT = resolve("f:/tmp/mobile-shots");
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch();

const setups = [
  { name: "s24-portrait", viewport: { width: 393, height: 852 }, dpr: 3 },
  { name: "s24-landscape", viewport: { width: 852, height: 393 }, dpr: 3 },
  { name: "iphone-se-landscape", viewport: { width: 667, height: 375 }, dpr: 2 },
];

for (const s of setups) {
  const ctx = await browser.newContext({
    viewport: s.viewport,
    deviceScaleFactor: s.dpr,
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; SM-S921U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
  });
  const page = await ctx.newPage();
  await page.goto("http://localhost:5173/", { waitUntil: "networkidle" });

  // Diagnostic on start screen
  const diag1 = await page.evaluate(() => ({
    docW: document.documentElement.scrollWidth,
    bodyW: document.body.scrollWidth,
    innerW: window.innerWidth,
  }));
  console.log(s.name, "(start):", diag1);
  await page.screenshot({ path: resolve(OUT, `${s.name}-start.png`) });

  // Click "Neuer Tower" then "Starten" then dismiss the recovery-code modal.
  try {
    await page.getByRole("button", { name: /neuer tower/i }).first().click({ force: true, timeout: 3000 });
    await page.waitForTimeout(800);
    await page.getByRole("button", { name: /^starten$/i }).first().click({ force: true, timeout: 3000 });
    // Recovery-code modal animates in over ~340ms. Poll for it.
    const understood = page.getByRole("button", { name: /verstanden/i });
    for (let i = 0; i < 12 && (await understood.count()) === 0; i++) {
      await page.waitForTimeout(250);
    }
    if (await understood.count()) {
      await understood.first().click({ force: true, timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(800);
    }
    // Wait for either the mobile bottom-nav or the desktop StatusBar to be present.
    await page.waitForSelector(".mobile-nav, .status-bar", { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1500);
  } catch (e) {
    console.log("  (could not enter game:", e.message, ")");
  }

  // Diagnostic in-game
  const diag2 = await page.evaluate(() => {
    const overflows = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const r = el.getBoundingClientRect();
      if (r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1) {
        overflows.push({
          tag: el.tagName,
          cls: (el.className?.toString?.() || "").slice(0, 50),
          left: Math.round(r.left),
          top: Math.round(r.top),
          right: Math.round(r.right),
          bottom: Math.round(r.bottom),
          w: Math.round(r.width),
          h: Math.round(r.height),
        });
      }
    }
    return {
      docW: document.documentElement.scrollWidth,
      docH: document.documentElement.scrollHeight,
      innerW: window.innerWidth,
      innerH: window.innerHeight,
      overflows: overflows.slice(0, 15),
    };
  });
  console.log(s.name, "(game):", JSON.stringify(diag2, null, 2));
  await page.screenshot({ path: resolve(OUT, `${s.name}-game.png`) });
  await ctx.close();
}

await browser.close();
console.log("Screenshots in:", OUT);
