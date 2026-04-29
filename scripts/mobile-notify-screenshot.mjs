// Verify the new MobileNotifyStack: trigger a few toasts via the toast
// store and snap the right-edge stream in expanded + collapsed states.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const OUT = resolve("f:/tmp/mobile-shots/notify");
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 393, height: 852 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; SM-S921U) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36",
});
const page = await ctx.newPage();
await page.goto("http://localhost:5173/", { waitUntil: "networkidle" });

await page.getByRole("button", { name: /neuer tower/i }).first().click({ force: true });
await page.waitForTimeout(800);
await page.getByRole("button", { name: /^starten$/i }).first().click({ force: true });
const understood = page.getByRole("button", { name: /verstanden/i });
for (let i = 0; i < 12 && (await understood.count()) === 0; i++) await page.waitForTimeout(250);
if (await understood.count()) await understood.first().click({ force: true });
await page.waitForSelector(".mobile-nav", { timeout: 5000 });

const skipTut = page.getByRole("button", { name: /tutorial überspringen/i });
if (await skipTut.count()) await skipTut.first().click({ force: true });
await page.waitForTimeout(400);

// Push a few toasts directly via the Pinia store. The toast store is exposed
// through pinia's instance — accessible via the tracker we hang on window.
await page.evaluate(() => {
  // Pinia stores expose themselves on the app context; reach through the
  // plain Pinia getActivePinia() proxy. Easier: reach via the Vue app's
  // `_context.config.globalProperties.$pinia`. Simplest: walk #app's
  // Vue instance.
  const root = document.querySelector("#app");
  // @ts-ignore
  const pinia = root && root.__vue_app__ && root.__vue_app__.config.globalProperties.$pinia;
  if (!pinia) return;
  const stores = pinia._s;
  const t = stores.get("toasts");
  if (!t) return;
  t.push({ kind: "celebrate", title: "Mara K. ist eingezogen", message: "Architektin · 2★ Wohnvibe", icon: "🏠" });
  t.push({ kind: "info", title: "Neues Café", message: "Laufkundschaft hat zugenommen.", icon: "☕" });
  t.set("congestion:5", { kind: "warn", title: "Aufzugsstau", message: "12 Personen warten · Etage 6", icon: "🛗" });
  t.push({ kind: "celebrate", title: "Quest erfüllt", message: "Erstes Hotel gebaut.", icon: "✦" });
  t.push({ kind: "warn", title: "Brand!", message: "Etage 4 · Restaurant", icon: "🔥" });
});

await page.waitForTimeout(400);
await page.screenshot({ path: resolve(OUT, "01-expanded.png") });
console.log("saved 01-expanded.png — all chips fresh + expanded");

// Wait for chips to auto-collapse (3s default, 5s for celebrate).
await page.waitForTimeout(5500);
await page.screenshot({ path: resolve(OUT, "02-collapsed.png") });
console.log("saved 02-collapsed.png — chips auto-collapsed to icons");

// Tap the topmost (newest) collapsed chip to re-expand.
const chips = page.locator(".notify-chip--collapsed");
if (await chips.count()) {
  await chips.first().click({ force: true });
  await page.waitForTimeout(500);
  await page.screenshot({ path: resolve(OUT, "03-tap-reexpands.png") });
  console.log("saved 03-tap-reexpands.png — tapping a collapsed chip re-expanded it");
}

await browser.close();
console.log("Notify shots in:", OUT);
