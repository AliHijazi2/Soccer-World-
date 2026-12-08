/**
 * Angezeigter Preis und eintippbarer Preis müssen übereinstimmen.
 *
 * Gemeldet: "72,7 Mio ist zu wenig — mindestens 72,7 Mio." Mbappés
 * Mindestpreis war 72.710.000 und wurde als "72,7 Mio" angezeigt; die
 * eingetippten 72,7 waren zehntausend zu wenig. 138 von 150 Spielern waren
 * dadurch unkaufbar.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { parseAmount } from "../src/amount.ts";
import { toField } from "../src/format.ts";
import { PLAYERS, TICK, minPriceOf, nextStep } from "../src/game.ts";

test("Jeder Mindestpreis lässt sich so eintippen, wie er dasteht", () => {
  for (const player of PLAYERS) {
    const floor = minPriceOf(player);
    const typed = parseAmount(toField(floor));
    assert.ok(typed.ok, `${player.n}: "${toField(floor)}" nicht lesbar`);
    assert.ok(typed.ok && typed.euros >= floor,
      `${player.n}: angezeigt ${toField(floor)} Mio = ${typed.ok && typed.euros}, ` +
      `verlangt aber ${floor}`);
  }
});

test("Auch der nächste Schritt über einem Gebot ist eintippbar", () => {
  for (let bid = 1_400_000; bid <= 400_000_000; bid += 1_300_000) {
    const floor = nextStep(bid);
    assert.equal(floor % TICK, 0, `Schritt über ${bid} liegt neben dem Raster`);
    const typed = parseAmount(toField(floor));
    assert.ok(typed.ok && typed.euros >= floor, `Schritt über ${bid}`);
    assert.ok(floor > bid, `Schritt über ${bid} ist keine Erhöhung`);
  }
});
