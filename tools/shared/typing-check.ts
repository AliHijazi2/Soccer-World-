/**
 * Hält den gemeldeten Fehler fest: Auf dem Handy verschwand die Tastatur beim
 * Tippen, weil die Seite sich im Sekundentakt neu aufbaute.
 */
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.ts";

const browser = await chromium.launch({ executablePath: chromiumPath() });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true,
  hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
});
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));

await page.goto("file:///home/user/Soccer-World-/dist/online/preview.html?demo=1",
  { waitUntil: "networkidle" });

await page.click("#setup-names");
await page.type("#setup-names", "Ali Mar", { delay: 120 });

// Über zwei Uhrentakte hinweg stehen bleiben — genau hier brach es vorher ab
await page.waitForTimeout(2500);
const mid = await page.evaluate(() => ({
  focused: document.activeElement?.id ?? "",
  value: (document.getElementById("setup-names") as HTMLInputElement)?.value ?? "",
}));

await page.type("#setup-names", "co Lisa", { delay: 120 });
await page.waitForTimeout(1500);
const after = await page.evaluate(() => ({
  focused: document.activeElement?.id ?? "",
  value: (document.getElementById("setup-names") as HTMLInputElement)?.value ?? "",
}));

console.log("nach 2,5 s Pause :", JSON.stringify(mid));
console.log("nach Weitertippen:", JSON.stringify(after));
console.log(after.focused === "setup-names" && after.value === "Ali Marco Lisa"
  ? "BESTANDEN — Feld behält Fokus und Text"
  : "DURCHGEFALLEN");

await page.click("button.primary");
await page.waitForTimeout(500);
await page.screenshot({ path: "dist/online/look-claim2.png" });
console.log("Fehler:", errors.length ? errors.slice(0, 4).join(" | ") : "keine");
await browser.close();
