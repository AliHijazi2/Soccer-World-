/**
 * Soccer World ohne Server.
 *
 * Dieselben Regeln wie die Serverfassung (packages/shared), nur läuft hier
 * alles im Browser jedes Mitspielers. Das geht nur, weil die Regeln rein sind:
 * gleiche Eingabe plus gleicher Seed ergibt bei allen dasselbe Ergebnis.
 * Deshalb braucht niemand eine Schiedsstelle — die Determiniertheit ist die
 * Schiedsstelle.
 */

import { createRng, hashSeed } from "../../shared/src/rules/rng.ts";
import { simulateMatch } from "../../shared/src/rules/match/simulate.ts";
import { pickBestEleven } from "../../shared/src/rules/lineup.ts";
import { generateFixtures } from "../../shared/src/rules/schedule.ts";
import { resolveAuction, minIncrement } from "../../shared/src/rules/auction/rules.ts";
import { DEFAULT_TACTICS, type MatchPlayer, type MatchSquad, type Position, type TickerEvent, type Trait }
  from "../../shared/src/types/match.ts";
import POOL from "./pool.json" with { type: "json" };

export interface PoolPlayer {
  id: string; n: string; p: Position; a: number; o: number;
  t: string; v: number; w: number; tr: Trait[]; at: number[];
}

export const PLAYERS: PoolPlayer[] = POOL as PoolPlayer[];
export const BY_ID = new Map(PLAYERS.map((p) => [p.id, p]));

/** Mindestkader nach GDD §2.4 */
export const SQUAD_MINIMUM = 14;
export const START_CASH = 400_000_000;
export const MATCHDAYS = 21;

export interface Club {
  id: string;
  name: string;
  ownerId: string | null;
  isBot: boolean;
  players: string[];
  spent: number;
}

export interface LeagueState {
  phase: "build" | "running" | "done";
  matchday: number;
  salt: number;
  /** Millisekunden, ab wann der nächste Schritt fällig ist */
  nextDueAt: number;
  /** Abstand zwischen zwei Spieltagen in Millisekunden */
  intervalMs: number;
}

export interface MatchRecord {
  id: string; matchday: number; home: string; away: string;
  hg: number; ag: number;
  /** Der Spielverlauf, den die Simulation ohnehin erzeugt (GDD §8.4) */
  events: TickerEvent[];
}

/** Alle Gebote: Verein → Spieler → Maximum */
export type BidBook = Record<string, Record<string, number>>;

export function cashOf(club: Club): number {
  return START_CASH - club.spent;
}

/**
 * Feinheit aller Preise, die jemand eintippen muss: 0,1 Millionen.
 *
 * Die Oberfläche zeigt Beträge mit einer Nachkommastelle. Ein Mindestpreis
 * von 72.710.000 erscheint darin als "72,7 Mio" — wer das eintippt, bietet
 * 72.700.000 und wird abgelehnt. Betroffen waren 138 von 150 Spielern. Preise
 * liegen deshalb auf demselben Raster wie ihre Anzeige.
 */
export const TICK = 100_000;

const snapUp = (value: number) => Math.ceil(value / TICK) * TICK;

export function minPriceOf(player: PoolPlayer): number {
  return Math.round(player.v * 0.55 / TICK) * TICK;
}

function toMatchPlayer(p: PoolPlayer, fitness: number): MatchPlayer {
  const [finishing, technique, vision, tackling, pace, goalkeeping] = p.at;
  return {
    id: p.id, name: p.n, position: p.p, naturalPosition: p.p,
    attrs: {
      finishing: finishing!, technique: technique!, vision: vision!,
      tackling: tackling!, pace: pace!, goalkeeping: goalkeeping!,
    },
    form: 70, fitness, morale: 70, traits: p.tr,
  };
}

/**
 * Stellt die beste Elf auf, die der Kader hergibt.
 *
 * Die Fitness wird aus Spieltag und Spieler-Kennung abgeleitet statt
 * mitgeschrieben: Das spart jedem Browser eine gemeinsame Zustandsspur, und
 * weil der Seed bei allen gleich ist, stellt auch jeder dieselbe Elf auf.
 */
export function squadOf(club: Club, matchday: number): MatchSquad | null {
  const players = club.players
    .map((id) => BY_ID.get(id))
    .filter((p): p is PoolPlayer => Boolean(p));
  if (players.length < 11) return null;

  const rng = createRng(hashSeed("fitness", club.id, matchday));
  const fitness = new Map(players.map((p) => [p.id, 60 + Math.round(rng.next() * 40)]));

  const picked = pickBestEleven(
    players.map((p) => ({
      id: p.id, naturalPosition: p.p, overall: p.o,
      fitness: fitness.get(p.id) ?? 80, available: true,
    })),
  );

  const starters = picked.starters.map(({ player, slot }) => {
    const source = BY_ID.get(player.id)!;
    return { ...toMatchPlayer(source, player.fitness), position: slot };
  });
  const bench = picked.bench.slice(0, 7).map((player) =>
    toMatchPlayer(BY_ID.get(player.id)!, player.fitness));

  return {
    clubId: club.id, clubName: club.name,
    starters, bench, tactics: DEFAULT_TACTICS, chemistry: 70,
  };
}

export function fixturesFor(clubs: Club[]): { matchday: number; home: string; away: string }[] {
  const ordered = [...clubs].sort((a, b) => a.id.localeCompare(b.id));
  const raw = generateFixtures(ordered.length, MATCHDAYS);
  return raw.map((f) => ({
    matchday: f.matchday,
    home: ordered[f.homeIndex]!.id,
    away: ordered[f.awayIndex]!.id,
  }));
}

export function playMatchday(
  clubs: Club[], matchday: number, salt: number,
): MatchRecord[] {
  const byId = new Map(clubs.map((c) => [c.id, c]));
  const results: MatchRecord[] = [];

  for (const fixture of fixturesFor(clubs).filter((f) => f.matchday === matchday)) {
    const home = byId.get(fixture.home);
    const away = byId.get(fixture.away);
    if (!home || !away) continue;
    const homeSquad = squadOf(home, matchday);
    const awaySquad = squadOf(away, matchday);
    // Wer keine elf Mann stellen kann, verliert kampflos — ein fehlender
    // Kader darf nicht den ganzen Spieltag aufhalten
    if (!homeSquad || !awaySquad) {
      results.push({
        id: `${matchday}-${fixture.home}-${fixture.away}`, matchday,
        home: fixture.home, away: fixture.away,
        hg: homeSquad ? 3 : 0, ag: awaySquad ? 3 : 0,
        events: [],
      });
      continue;
    }
    const result = simulateMatch(
      homeSquad, awaySquad,
      { homeSupport: 0.6, isDerby: false },
      hashSeed("match", String(salt), fixture.home, fixture.away, matchday),
    );
    results.push({
      id: `${matchday}-${fixture.home}-${fixture.away}`, matchday,
      home: fixture.home, away: fixture.away,
      hg: result.homeGoals, ag: result.awayGoals,
      // Nur die erzählenden Momente behalten — jeder Fehlpass wäre Ballast
      events: result.events.filter((e) => e.type !== "big_chance").map((e) => ({ ...e })),
    });
  }
  return results;
}

export interface TableRow {
  clubId: string; name: string; played: number; won: number; drawn: number;
  lost: number; goals: number; against: number; points: number;
}

export function standings(clubs: Club[], matches: MatchRecord[]): TableRow[] {
  const rows = new Map<string, TableRow>(clubs.map((c) => [c.id, {
    clubId: c.id, name: c.name, played: 0, won: 0, drawn: 0, lost: 0,
    goals: 0, against: 0, points: 0,
  }]));

  for (const m of matches) {
    const home = rows.get(m.home), away = rows.get(m.away);
    if (!home || !away) continue;
    home.played++; away.played++;
    home.goals += m.hg; home.against += m.ag;
    away.goals += m.ag; away.against += m.hg;
    if (m.hg > m.ag) { home.won++; home.points += 3; away.lost++; }
    else if (m.hg < m.ag) { away.won++; away.points += 3; home.lost++; }
    else { home.drawn++; away.drawn++; home.points++; away.points++; }
  }

  return [...rows.values()].sort((a, b) =>
    b.points - a.points ||
    (b.goals - b.against) - (a.goals - a.against) ||
    b.goals - a.goals ||
    a.name.localeCompare(b.name));
}

export interface AuctionView {
  playerId: string;
  leaderClubId: string | null;
  displayPrice: number;
  leaderMax: number;
}

/**
 * Wertet alle Gebote aus.
 *
 * Die Reihenfolge ist fest (teuerste Spieler zuerst), und `resolveAuction` ist
 * reihenfolgeunabhängig — deshalb kommt jeder Browser auf dasselbe Ergebnis,
 * ohne dass jemand die Auswertung "besitzt". Das Budget wird dabei mitgeführt:
 * Wer sein Geld schon gebunden hat, kann den nächsten nicht mehr gewinnen.
 */
export function resolveAll(
  clubs: Club[], bids: BidBook, placedOrder: Record<string, number> = {},
): { won: Record<string, string>; prices: Record<string, number> } {
  const budget = new Map(clubs.map((c) => [c.id, START_CASH]));
  const won: Record<string, string> = {};
  const prices: Record<string, number> = {};

  const contested = [...new Set(Object.values(bids).flatMap((b) => Object.keys(b)))]
    .map((id) => BY_ID.get(id))
    .filter((p): p is PoolPlayer => Boolean(p))
    .sort((a, b) => b.v - a.v || a.id.localeCompare(b.id));

  for (const player of contested) {
    const minPrice = minPriceOf(player);
    const entries = Object.entries(bids)
      .map(([clubId, book]) => ({
        clubId, maxAmount: book[player.id] ?? 0,
        placedAt: placedOrder[`${clubId}:${player.id}`] ?? 0,
      }))
      .filter((b) => b.maxAmount >= minPrice && (budget.get(b.clubId) ?? 0) >= b.maxAmount);

    const state = resolveAuction(entries, minPrice);
    if (!state.leaderClubId) continue;
    won[player.id] = state.leaderClubId;
    prices[player.id] = state.displayPrice;
    budget.set(state.leaderClubId, (budget.get(state.leaderClubId) ?? 0) - state.displayPrice);
  }
  return { won, prices };
}

/** Stand einer einzelnen Auktion, wie ihn die Oberfläche zeigt */
export function auctionView(playerId: string, bids: BidBook): AuctionView {
  const player = BY_ID.get(playerId)!;
  const entries = Object.entries(bids)
    .map(([clubId, book]) => ({ clubId, maxAmount: book[playerId] ?? 0, placedAt: 0 }))
    .filter((b) => b.maxAmount > 0);
  const state = resolveAuction(entries, minPriceOf(player));
  return {
    playerId, leaderClubId: state.leaderClubId,
    displayPrice: state.displayPrice, leaderMax: state.leaderMax,
  };
}

export function nextStep(current: number): number {
  return snapUp(current + minIncrement(current));
}

const DEFENDERS: Position[] = ["CB", "RB", "LB"];

/**
 * Füllt zu kleine Kader mit den schlechtesten freien Spielern auf (GDD §2.4).
 *
 * Wer die Aufbauphase verschläft, soll antreten können — sonst verliert er
 * jedes Spiel kampflos, und seine Gegner gewinnen 21-mal geschenkt. Das
 * verzerrt die Tabelle für alle, nicht nur für ihn.
 */
export function fillShortSquads(clubs: Club[]): Record<string, string[]> {
  const taken = new Set(clubs.flatMap((c) => c.players));
  const pool = PLAYERS.filter((p) => !taken.has(p.id))
    .sort((a, b) => a.o - b.o || a.id.localeCompare(b.id));

  const added: Record<string, string[]> = {};
  const take = (positions: Position[] | null): PoolPlayer | undefined => {
    const index = positions
      ? pool.findIndex((p) => positions.includes(p.p))
      : 0;
    if (index < 0) return pool.shift();
    return pool.splice(index, 1)[0];
  };

  for (const club of clubs) {
    const squad = club.players.map((id) => BY_ID.get(id)).filter(Boolean) as PoolPlayer[];
    const missing: (Position[] | null)[] = [];
    // Pflichtpositionen zuerst, sonst stehen am Ende vierzehn Feldspieler
    // ohne Torwart da
    if (!squad.some((p) => p.p === "GK")) missing.push(["GK"]);
    for (let i = squad.filter((p) => DEFENDERS.includes(p.p)).length; i < 3; i++) {
      missing.push(DEFENDERS);
    }
    while (squad.length + missing.length < SQUAD_MINIMUM) missing.push(null);

    const chosen: string[] = [];
    for (const positions of missing) {
      const player = take(positions);
      if (!player) break;
      chosen.push(player.id);
    }
    if (chosen.length > 0) added[club.id] = chosen;
  }
  return added;
}

/** Der Bot bietet knapp und berechenbar — er soll Druck machen, nicht gewinnen */
export function botBids(club: Club, bids: BidBook, salt: number): Record<string, number> {
  const rng = createRng(hashSeed("bot", club.id, String(salt)));
  const own = { ...(bids[club.id] ?? {}) };
  const taken = new Set(Object.values(bids).flatMap((b) => Object.keys(b)));
  const wanted = PLAYERS
    .filter((p) => !taken.has(p.id) && !club.players.includes(p.id))
    .sort((a, b) => b.o - a.o);

  let budget = cashOf(club) * 0.8;
  for (const player of wanted) {
    if (Object.keys(own).length + club.players.length >= SQUAD_MINIMUM + 3) break;
    const price = Math.round(minPriceOf(player) * (1 + rng.next() * 0.25));
    if (price > budget) continue;
    own[player.id] = price;
    budget -= price;
  }
  return own;
}
