/**
 * Findet den vorinstallierten Browser der Umgebung.
 *
 * Playwright erwartet eine bestimmte Build-Nummer, die Umgebung bringt eine
 * andere mit, und die ändert sich mit jedem neuen Container. Ein fest
 * verdrahteter Pfad war deshalb schon zweimal falsch — also wird gesucht,
 * statt geraten. `playwright install` ist hier weder nötig noch erlaubt.
 */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = "/opt/pw-browsers";

export function chromiumPath(): string | undefined {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  if (!existsSync(ROOT)) return undefined;  // Playwright sucht dann selbst

  // Höchste Build-Nummer zuerst, damit bei mehreren Ständen der neueste gewinnt
  const candidates = readdirSync(ROOT)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));

  // Auch die Ordnernamen innerhalb eines Builds wechseln (chrome-linux,
   // chrome-linux64, ...), deshalb wird eine Ebene tiefer gesucht
  for (const dir of [...candidates, "chromium"]) {
    const base = join(ROOT, dir);
    if (!existsSync(base)) continue;
    for (const inner of readdirSync(base)) {
      for (const binary of ["chrome", "Chromium.app/Contents/MacOS/Chromium"]) {
        const full = join(base, inner, binary);
        if (existsSync(full)) return full;
      }
    }
  }
  return undefined;
}
