#!/usr/bin/env node
import { chromium } from "playwright";

const URL = process.env.DEV_URL ?? "http://localhost:5175";

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const page = await ctx.newPage();

page.on("console", (m) => {
  const t = m.type();
  if (t === "error" || t === "warning") {
    console.log(`[${t}]`, m.text().substring(0, 300));
  }
});
page.on("pageerror", (e) => console.log("[pageerror]", e.message));

await page.goto(URL, { waitUntil: "networkidle", timeout: 15_000 });
await page.waitForTimeout(1000);
await page.locator('button:has-text("Neuer Tower")').first().click();
await page.waitForTimeout(400);
await page.locator('button:has-text("starten")').first().click();
await page.waitForTimeout(3500);

// Save the canvas content to disk for inspection
const dataUrl = await page.evaluate(() => {
  const canvas = document.querySelector("canvas");
  return canvas ? canvas.toDataURL("image/png") : null;
});
if (dataUrl) {
  const fs = await import("node:fs");
  const buf = Buffer.from(dataUrl.split(",")[1], "base64");
  fs.writeFileSync("f:/tmp/canvas_only.png", buf);
  console.log("wrote f:/tmp/canvas_only.png size=" + buf.length);
}

await browser.close();
