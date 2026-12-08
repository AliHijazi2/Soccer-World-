/** Spielt eine Liga bis zum ersten Spieltag durch und öffnet den Spielbericht. */
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.ts";

const browser = await chromium.launch({ executablePath: chromiumPath() });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
});
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));

// Aufbauphase und Spieltakt auf Sekunden stellen, damit der Lauf kurz bleibt
await page.addInitScript(() => {
  const open = Date.now;
  let offset = 0;
  (window as any).__skip = (ms: number) => { offset += ms; };
  Date.now = () => open() + offset;
});

await page.goto("file:///home/user/Soccer-World-/dist/online/preview.html?demo=1",
  { waitUntil: "networkidle" });
await page.fill("#setup-names", "Ali Marco Lisa");
await page.click("button.primary");
await page.waitForTimeout(300);
await page.click("button.primary");              // Verein wählen
await page.waitForTimeout(300);

// Aufbauphase überspringen, dann den ersten Spieltag abwarten
await page.evaluate(() => (window as any).__skip(11 * 60 * 1000));
await page.waitForTimeout(2000);
await page.evaluate(() => (window as any).__skip(6 * 60 * 1000));
await page.waitForTimeout(2000);

await page.click("nav .tab:nth-child(4)");       // Spiele
await page.waitForTimeout(400);
const cards = await page.locator(".card.tappable").count();
console.log("Partien in der Liste:", cards);
await page.screenshot({ path: "dist/online/look-results.png" });

if (cards > 0) {
  await page.locator(".card.tappable").first().click();
  await page.waitForTimeout(400);
  const lines = await page.locator(".tick").count();
  console.log("Zeilen im Spielbericht:", lines);
  const sample = await page.locator(".tick .said").allTextContents();
  for (const line of sample.slice(0, 6)) console.log("  ·", line);
  const unresolved = sample.filter((t) => /^\[|\{/.test(t));
  console.log("Unaufgelöste Vorlagen:", unresolved.length ? unresolved : "keine");
  await page.screenshot({ path: "dist/online/look-ticker.png" });
}
console.log("Fehler:", errors.length ? errors.slice(0, 4).join(" | ") : "keine");
await browser.close();
