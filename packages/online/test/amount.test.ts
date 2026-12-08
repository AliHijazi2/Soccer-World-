/**
 * Hält den gemeldeten Fehler fest: "72000000" für 72 Millionen wurde mit
 * "Dafür reicht dein ungebundenes Geld nicht" abgelehnt, weil die Eingabe
 * stur mal eine Million gerechnet wurde.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { parseAmount } from "../src/amount.ts";

const MIO = 1_000_000;

test("Kleine Zahlen sind Millionen, große sind Euro", () => {
  const cases: [string, number | null][] = [
    ["72", 72 * MIO],
    ["72,7", 72.7 * MIO],
    ["72.7", 72.7 * MIO],
    ["400", 400 * MIO],
    ["1,43", 1.43 * MIO],
    // Genau der Fall aus dem Fehlerbericht
    ["72000000", 72 * MIO],
    ["72.000.000", 72 * MIO],
    ["1430000", 1.43 * MIO],
  ];
  for (const [input, expected] of cases) {
    assert.equal(parseAmount(input), expected, `"${input}"`);
  }
});

test("Einheit und Leerzeichen dürfen mitgetippt werden", () => {
  assert.equal(parseAmount("72 Mio"), 72 * MIO);
  assert.equal(parseAmount("72mio"), 72 * MIO);
  assert.equal(parseAmount("  85  "), 85 * MIO);
  assert.equal(parseAmount("72 €"), 72 * MIO);
});

test("Unbrauchbares wird abgelehnt statt geraten", () => {
  for (const input of ["", "   ", "abc", "0", "-5"]) {
    assert.equal(parseAmount(input), null, `"${input}"`);
  }
});

test("Zwischen den Einheiten liegt eine eindeutige Lücke", () => {
  // Das höchste sinnvolle Millionengebot ist das Startkapital, 400.
  // Der billigste Mindestpreis in Euro ist 1.430.000. Dazwischen kann
  // keine Eingabe falsch zugeordnet werden.
  assert.equal(parseAmount("9999"), 9999 * MIO);
  assert.equal(parseAmount("10000"), 10_000);
});
