import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

mkdirSync("f:/tmp", { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 2,
});
const page = await ctx.newPage();

page.on("console", (msg) => {
  const t = msg.type();
  if (t === "error") console.error(`[page:error] ${msg.text()}`);
});
page.on("pageerror", (err) => console.error(`[page:exception] ${err.message}`));

await page.goto("http://localhost:5173", { waitUntil: "networkidle", timeout: 20_000 });
await page.waitForTimeout(1500);

// Click the first big "Neuer Tower" button
const newTowerBtn = page.locator("button", { hasText: "Neuer Tower" }).first();
if (await newTowerBtn.isVisible().catch(() => false)) {
  await newTowerBtn.click();
  await page.waitForTimeout(700);
  // Now there's a name dialog with a "Starten" / "Erstellen" button
  const candidates = ["Starten", "Erstellen", "Los", "Spielen", "Bestätigen", "OK"];
  for (const t of candidates) {
    const b = page.locator("button", { hasText: t }).first();
    if (await b.isVisible().catch(() => false)) {
      await b.click();
      console.log("clicked", t);
      break;
    }
  }
  await page.waitForTimeout(3000);
}

await page.screenshot({ path: "f:/tmp/tech-game-before.png" });
console.log("saved f:/tmp/tech-game-before.png");

// Open tech tree (T)
await page.keyboard.press("t");
await page.waitForTimeout(900);

await page.screenshot({ path: "f:/tmp/tech-tree.png" });
console.log("saved f:/tmp/tech-tree.png");

await browser.close();
