// Verify the room → person drill-down stacks correctly on mobile.
// Opens RoomDetail, then taps a person inside it, and snaps both states.
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const OUT = resolve("f:/tmp/mobile-shots/drilldown");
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

// Use the Pinia stores via window if exposed; otherwise fake the selection by
// setting the URL hash, or directly call ui.selectRoom via evaluate.
// Easier approach: programmatically open RoomDetail by selecting a starter
// room (Lobby has id "lobby-0" in createInitialState).
// (We just click the canvas to open RoomDetail — no need for store access.)

// Tap roughly center of canvas — there's a starter Lobby at floor 0.
// Then if no detail opens, fall back to opening Menschen sheet which has
// a person list to tap.
await page.locator(".tower-canvas canvas").click({ position: { x: 200, y: 720 } });
await page.waitForTimeout(800);
await page.screenshot({ path: resolve(OUT, "01-room-detail.png") });
console.log("saved 01-room-detail.png");

// If a person row is visible inside the room detail, tap it. Otherwise
// fall back to opening the people sheet and drilling in there.
const personChip = page.locator(".room-detail [data-person-id], .room-detail__person, .room-detail button:has-text('K.')");
if (await personChip.count()) {
  await personChip.first().click({ force: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: resolve(OUT, "02-person-over-room.png") });
  console.log("saved 02-person-over-room.png");
} else {
  // Fallback: open Menschen sheet and tap a person — that doesn't reproduce
  // the bug (which is room→person drill-down) but verifies PersonDetail layout.
  await page.locator(".mobile-nav__btn", { hasText: /menschen/i }).click({ force: true });
  await page.waitForSelector(".people-row", { timeout: 3000 }).catch(() => {});
  const row = page.locator(".people-row");
  if (await row.count()) {
    await row.first().click({ force: true });
    await page.waitForTimeout(700);
    await page.screenshot({ path: resolve(OUT, "02-person-fallback.png") });
    console.log("saved 02-person-fallback.png (fallback — no person inside room)");
  } else {
    console.log("(no persons available to drill into yet)");
  }
}

await browser.close();
console.log("Drilldown shots in:", OUT);
