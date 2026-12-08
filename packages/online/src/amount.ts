/**
 * Liest den Betrag aus dem Gebotsfeld. Das Feld rechnet in Millionen.
 *
 * Hinter dem Feld steht "Mio", und daran richtet sich die Eingabe: 72 sind
 * 72 Millionen, 0,1 sind hunderttausend. Wer den vollen Betrag eintippt,
 * bekommt keine stille Umdeutung, sondern einen Hinweis — eine Eingabe, die
 * mal so und mal so gelesen wird, ist beim Bieten gefährlicher als eine
 * abgelehnte.
 */

/** Oberhalb davon hat jemand ersichtlich Euro statt Millionen getippt */
export const MILLIONS_LIMIT = 1000;

export type Amount =
  | { ok: true; euros: number; millions: number }
  | { ok: false; reason: "empty" | "not_a_number" | "looks_like_euros" };

export function parseAmount(raw: string): Amount {
  const cleaned = raw.toLowerCase().replace(/mio\.?|mill?\.?|€|eur|\s/g, "").trim();
  if (!cleaned) return { ok: false, reason: "empty" };

  // Beträge in diesem Feld sind klein, deshalb trennt sowohl Komma als auch
  // Punkt die Nachkommastellen. Ein Tausenderpunkt wäre hier sinnlos.
  const millions = Number(cleaned.replace(",", "."));
  if (!Number.isFinite(millions) || millions <= 0) {
    return { ok: false, reason: "not_a_number" };
  }
  if (millions >= MILLIONS_LIMIT) {
    return { ok: false, reason: "looks_like_euros" };
  }
  return { ok: true, millions, euros: Math.round(millions * 1_000_000) };
}
