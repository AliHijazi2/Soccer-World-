/** Einmalige Ansicht der Online-Seite vor dem Veröffentlichen. */
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.ts";

const browser = await chromium.launch({ executablePath: chromiumPath() });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

await page.goto("file:///home/user/Soccer-World-/dist/online/preview.html?demo=1",
  { waitUntil: "networkidle" });
await page.screenshot({ path: "dist/online/look-setup.png" });

// Liga anlegen und in die Aufbauphase gehen
await page.fill("input.input", "Ali Marco Lisa");
await page.click("button.primary");
await page.waitForTimeout(600);
await page.screenshot({ path: "dist/online/look-claim.png" });

await page.click("button.primary");
await page.waitForTimeout(600);
await page.screenshot({ path: "dist/online/look-market.png" });

console.log("Fehler:", errors.length ? errors.slice(0, 6).join(" | ") : "keine");
await browser.close();
