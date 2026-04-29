// Capture build-sheet screenshots across categories so we can review the
// per-room SVG previews (RoomPreview.vue) at thumbnail size.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const OUT = resolve("f:/tmp/mobile-shots/build-variety");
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

// Skip tutorial.
const skipTut = page.getByRole("button", { name: /tutorial überspringen/i });
if (await skipTut.count()) await skipTut.first().click({ force: true });
await page.waitForTimeout(500);

// Open build sheet.
await page.locator(".mobile-nav__btn", { hasText: /bauen/i }).click({ force: true });
await page.waitForSelector(".bp-scroller", { timeout: 3000 });
await page.waitForTimeout(800);

const categories = ["Basis", "Gewerbe", "Wohnen", "Transport", "Amenities", "Entertainment"];
for (const cat of categories) {
  const pill = page.locator(".bp-cats__pill", { hasText: new RegExp(`^${cat}$`, "i") });
  if (!(await pill.count())) continue;
  await pill.first().click({ force: true });
  await page.waitForTimeout(700);
  // Take a snap of the active card; also scroll the carousel a bit so we see
  // peeks of the next-room previews.
  const file = `cat-${cat.toLowerCase()}.png`;
  await page.screenshot({ path: resolve(OUT, file) });
  console.log(`saved ${file}`);

  // Scroll carousel one card right to capture another preview.
  const scroller = page.locator(".bp-scroller");
  await scroller.evaluate((el) => {
    el.scrollBy({ left: 254, behavior: "smooth" });
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: resolve(OUT, `cat-${cat.toLowerCase()}-2.png`) });
}

await browser.close();
console.log("Variety shots in:", OUT);
