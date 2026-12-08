/** Geldbeträge, wie sie in der Oberfläche stehen. */

export function money(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(".", ",")} Mio`;
  return `${Math.round(value / 1000)} Tsd`;
}

/** Der Betrag, wie er ins Gebotsfeld gehört — in Millionen, eine Nachkommastelle */
export function toField(value: number): string {
  return (value / 1_000_000).toFixed(1).replace(".", ",");
}
