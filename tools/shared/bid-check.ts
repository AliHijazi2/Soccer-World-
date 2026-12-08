/** Prüft die gemeldete Eingabe im Browser, genau wie auf dem Handy getippt. */
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.ts";

const browser = await chromium.launch({ executablePath: chromiumPath() });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
});
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));

await page.goto("file:///home/user/Soccer-World-/dist/online/preview.html?demo=1",
  { waitUntil: "networkidle" });
await page.fill("#setup-names", "Ali Marco Lisa");
await page.click("button.primary");
await page.waitForTimeout(400);
await page.click("button.primary");          // Verein wählen
await page.waitForTimeout(400);

const first = await page.locator(".card").first();
const input = first.locator("input");
const id = await input.getAttribute("id");

// Genau die Eingabe aus dem Fehlerbericht
await input.fill("72000000");
await page.waitForTimeout(200);
console.log("Eingabe 72000000 →", await first.locator(".echo").textContent());
await page.screenshot({ path: "dist/online/look-bid.png" });

await first.locator("button.primary").click();
await page.waitForTimeout(500);
const note = await page.locator(".note").count();
console.log(note === 0 ? "Gebot angenommen" : "abgelehnt: " + await page.locator(".note").textContent());

// Gegentest: derselbe Betrag in Euro, diesmal über dem Mindestpreis
await input.fill("73000000");
await page.waitForTimeout(200);
console.log("Eingabe 73000000 →", await first.locator(".echo").textContent());
await first.locator("button.primary").click();
await page.waitForTimeout(500);
console.log("Gebot steht:", await first.locator(".mine").textContent().catch(() => "—"));

// Und in Millionen getippt
const second = page.locator(".card").nth(1);
await second.locator("input").fill("73");
await page.waitForTimeout(200);
console.log("Eingabe 73       →", await second.locator(".echo").textContent());
console.log("Feld:", id);
console.log("Fehler:", errors.length ? errors.slice(0, 4).join(" | ") : "keine");
await browser.close();
