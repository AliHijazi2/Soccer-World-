/**
 * Liest einen Geldbetrag so, wie Leute ihn tippen.
 *
 * "72" und "72,7" sind Millionen, "72000000" und "72.000.000" sind Euro.
 * Dazwischen liegt eine Lücke von Faktor 25 (höchstes Budget 400 Mio, billigster
 * Mindestpreis 1,43 Mio), also ist die Unterscheidung eindeutig. Vorher wurde
 * stur mal eine Million gerechnet — wer den vollen Betrag eintippte, bekam ein
 * Gebot über 72 Billionen und eine unverständliche Absage.
 */
export function parseAmount(raw: string): number | null {
  const cleaned = raw.toLowerCase().replace(/mio|mill?\.?|€|\s/g, "").trim();
  if (!cleaned) return null;

  // Punkte sind Tausendertrennzeichen, sobald ein Komma dabei ist oder
  // dahinter genau drei Ziffern stehen
  const normalised = /,/.test(cleaned)
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned.replace(/\.(?=\d{3}\b)/g, "");

  const value = Number(normalised);
  if (!Number.isFinite(value) || value <= 0) return null;

  // Unter zehntausend kann niemand Euro meinen — der billigste Spieler kostet
  // 1,43 Millionen
  return Math.round(value < 10_000 ? value * 1_000_000 : value);
}
