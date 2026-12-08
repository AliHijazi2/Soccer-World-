/**
 * Das Gebotsfeld rechnet in Millionen — hinter dem Feld steht "Mio".
 *
 * Der Vorgänger deutete große Zahlen stillschweigend als Euro um. Das ist
 * beim Bieten gefährlicher als eine Absage: Wer sich vertippt, soll es sehen,
 * nicht versehentlich das Zwanzigfache bieten.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { parseAmount } from "../src/amount.ts";

const MIO = 1_000_000;

function euros(raw: string): number | null {
  const parsed = parseAmount(raw);
  return parsed.ok ? parsed.euros : null;
}

test("Die Zahl im Feld sind Millionen", () => {
  assert.equal(euros("72"), 72 * MIO);
  assert.equal(euros("0,1"), 100_000);
  assert.equal(euros("0.1"), 100_000);
  assert.equal(euros("72,7"), 72.7 * MIO);
  assert.equal(euros("1,43"), 1.43 * MIO);
  assert.equal(euros("400"), 400 * MIO);
});

test("Die mitgetippte Einheit stört nicht", () => {
  assert.equal(euros("72 Mio"), 72 * MIO);
  assert.equal(euros("72mio"), 72 * MIO);
  assert.equal(euros("  85  "), 85 * MIO);
  assert.equal(euros("72 €"), 72 * MIO);
});

test("Der volle Eurobetrag wird abgelehnt, nicht umgedeutet", () => {
  // Genau die Eingabe aus dem Fehlerbericht
  const parsed = parseAmount("72000000");
  assert.equal(parsed.ok, false);
  assert.equal(parsed.ok === false && parsed.reason, "looks_like_euros");
  assert.equal(euros("1430000"), null);
});

test("Unbrauchbares wird benannt, nicht geraten", () => {
  for (const [input, reason] of [
    ["", "empty"], ["   ", "empty"],
    ["abc", "not_a_number"], ["0", "not_a_number"], ["-5", "not_a_number"],
  ] as const) {
    const parsed = parseAmount(input);
    assert.equal(parsed.ok, false, `"${input}"`);
    assert.equal(parsed.ok === false && parsed.reason, reason, `"${input}"`);
  }
});

test("Die Grenze liegt weit über jedem möglichen Gebot", () => {
  // Das Startkapital sind 400 Millionen, mehr kann niemand bieten
  assert.equal(euros("999"), 999 * MIO);
  assert.equal(parseAmount("1000").ok, false);
});
