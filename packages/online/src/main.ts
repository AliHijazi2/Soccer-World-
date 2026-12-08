/**
 * Die serverlose Fassung von Soccer World.
 *
 * Der gemeinsame Zustand liegt in `db`, die Regeln laufen in jedem Browser.
 * Gebote schreibt jeder nur in sein eigenes Dokument — dadurch kann sich
 * niemand gegenseitig überschreiben, und weil `resolveAuction`
 * reihenfolgeunabhängig ist, errechnet trotzdem jeder denselben Führenden.
 */

import { parseAmount } from "./amount.ts";
import { money, toField } from "./format.ts";
import { render as sentence } from "../../shared/src/text/engine.ts";
import { TICKER_TEMPLATES, TICKER_WORDS } from "../../shared/src/text/ticker.de.ts";
import { hashSeed } from "../../shared/src/rules/rng.ts";
import {
  BY_ID, PLAYERS, SQUAD_MINIMUM, START_CASH, MATCHDAYS,
  auctionView, botBids, cashOf, fillShortSquads, fixturesFor, minPriceOf, nextStep,
  playMatchday, resolveAll, standings,
  type BidBook, type Club, type LeagueState, type MatchRecord,
} from "./game.ts";

// ---------------------------------------------------------------- Hilfsmittel

const $ = (sel: string) => document.querySelector(sel) as HTMLElement;

/**
 * Was gerade getippt wird, überlebt den Neuaufbau.
 *
 * Die Seite baut sich bei jeder Änderung neu auf. Ohne diesen Zwischenspeicher
 * verschwindet dabei der halb getippte Text, und auf dem Handy klappt die
 * Tastatur weg, weil ihr Eingabefeld unter ihr weggezogen wird.
 */
const drafts = new Map<string, string>();

function field(id: string, placeholder: string, numeric = false): HTMLInputElement {
  const input = document.createElement("input");
  input.className = numeric ? "input small" : "input";
  input.id = id;
  input.placeholder = placeholder;
  if (numeric) { input.type = "text"; input.inputMode = "decimal"; }
  input.value = drafts.get(id) ?? "";
  input.addEventListener("input", () => drafts.set(id, input.value));
  return input;
}

function text(el: HTMLElement, value: string): HTMLElement {
  el.textContent = value;
  return el;
}

function el(tag: string, className = "", content = ""): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

// ------------------------------------------------------------------- Zustand

interface Store {
  state: LeagueState | null;
  clubs: Club[];
  bids: BidBook;
  bidOwners: Record<string, string>;   // Verein → Nutzer
  results: MatchRecord[];
  myClubId: string | null;
  myUserId: string | null;
  tab: "markt" | "kader" | "tabelle" | "ergebnisse";
  /** Geöffneter Spielbericht, sonst null */
  openMatch: string | null;
  busy: boolean;
  note: string;
}

const store: Store = {
  state: null, clubs: [], bids: {}, bidOwners: {}, results: [],
  myClubId: null, myUserId: null, tab: "markt", openMatch: null, busy: false, note: "",
};

let db: any = null;
let user: any = null;

// --------------------------------------------------------------------- Ablauf

/**
 * Treibt die Liga voran, wenn etwas fällig ist.
 *
 * Es gibt keinen Server, der um 17 Uhr anstößt — also stößt der erste an, der
 * die Seite offen hat. Weil die Simulation deterministisch ist, kommt dabei
 * immer dasselbe heraus, auch wenn zwei Browser gleichzeitig rechnen.
 */
async function advanceIfDue(): Promise<void> {
  const state = store.state;
  if (!db || !state || store.busy) return;
  if (Date.now() < state.nextDueAt) return;
  if (state.phase === "done") return;

  store.busy = true;
  try {
    if (state.phase === "build") {
      await closeBuildPhase(state);
    } else {
      await runNextMatchday(state);
    }
  } finally {
    store.busy = false;
  }
}

async function closeBuildPhase(state: LeagueState): Promise<void> {
  const book: BidBook = { ...store.bids };
  for (const club of store.clubs) {
    if (club.isBot) book[club.id] = botBids(club, book, state.salt);
  }

  const { won, prices } = resolveAll(store.clubs, book);
  const afterAuction = store.clubs.map((club) => {
    const bought = Object.entries(won)
      .filter(([, clubId]) => clubId === club.id)
      .map(([playerId]) => playerId);
    return {
      ...club,
      players: [...club.players, ...bought],
      spent: club.spent + bought.reduce((sum, id) => sum + (prices[id] ?? 0), 0),
    };
  });

  // Wer zu wenige hat, bekommt Freie Agenten — sonst tritt er nicht an
  const filled = fillShortSquads(afterAuction);
  for (const club of afterAuction) {
    const extra = filled[club.id] ?? [];
    await db.doc(`clubs/${club.id}`).update({
      players: [...club.players, ...extra], spent: club.spent,
    });
  }

  await db.doc("league/state").update({
    phase: "running", matchday: 0, nextDueAt: Date.now() + state.intervalMs,
  });
}

async function runNextMatchday(state: LeagueState): Promise<void> {
  const next = state.matchday + 1;
  if (next > MATCHDAYS) {
    await db.doc("league/state").update({ phase: "done" });
    return;
  }
  const played = playMatchday(store.clubs, next, state.salt);
  await db.doc(`results/md${next}`).set({ matchday: next, matches: played });
  await db.doc("league/state").update({
    matchday: next, nextDueAt: Date.now() + state.intervalMs,
  });
}

// --------------------------------------------------------------- Einrichtung

async function createLeague(names: string[], buildMinutes: number, intervalMinutes: number) {
  const salt = Math.floor(Math.random() * 2 ** 30);
  const clubs: Club[] = names.map((name, index) => ({
    id: `c${index}`, name: `${name} FC`, ownerId: null, isBot: false,
    players: [], spent: 0,
  }));
  // Bei ungerader Zahl füllt ein Bot auf — sonst geht kein Spielplan auf
  if (clubs.length % 2 !== 0) {
    clubs.push({
      id: `c${clubs.length}`, name: "FC Automat", ownerId: null, isBot: true,
      players: [], spent: 0,
    });
  }
  for (const club of clubs) await db.doc(`clubs/${club.id}`).set(club as any);
  await db.doc("league/state").set({
    phase: "build", matchday: 0, salt,
    nextDueAt: Date.now() + buildMinutes * 60_000,
    intervalMs: intervalMinutes * 60_000,
  });
}

async function claimClub(clubId: string) {
  if (!store.myUserId) return;
  await db.doc(`clubs/${clubId}`).update({ ownerId: store.myUserId });
}

async function placeBid(playerId: string, amount: number) {
  if (!store.myClubId || !store.myUserId) return;
  const mine = { ...(store.bids[store.myClubId] ?? {}) };
  mine[playerId] = amount;
  await db.doc(`bids/${store.myUserId}`).set({ clubId: store.myClubId, bids: mine });
}

// ------------------------------------------------------------------ Oberfläche

/** Sagt beim Fehlversuch, was das Feld erwartet — statt nur "ungültig" */
function amountProblem(reason: "empty" | "not_a_number" | "looks_like_euros"): string {
  if (reason === "looks_like_euros") {
    return "Das Feld rechnet in Millionen. Für 72 Millionen tippst du 72, für 100.000 tippst du 0,1.";
  }
  if (reason === "not_a_number") return "Das ist keine Zahl.";
  return "Trag erst einen Betrag ein.";
}

function myClub(): Club | null {
  return store.clubs.find((c) => c.id === store.myClubId) ?? null;
}

/** Was ein Verein durch laufende Gebote bereits gebunden hat */
function committed(clubId: string): number {
  return Object.values(store.bids[clubId] ?? {}).reduce((a, b) => a + b, 0);
}

function renderSetup(root: HTMLElement) {
  root.appendChild(el("h1", "title", "Soccer World"));
  root.appendChild(el("p", "lead",
    "Noch keine Liga. Trag die Vornamen ein — für jeden entsteht ein Verein."));

  const input = field("setup-names", "Ali, Marco, Lisa");
  root.appendChild(input);

  const tempoLabel = el("p", "label", "Tempo");
  root.appendChild(tempoLabel);
  const select = document.createElement("select");
  select.className = "input";
  select.id = "setup-tempo";
  for (const [value, caption] of [
    ["10|5", "Schnell — 10 Min Markt, dann alle 5 Min ein Spieltag"],
    ["60|30", "Gemütlich — 1 Std Markt, dann alle 30 Min"],
    ["1440|240", "Über Tage — 24 Std Markt, dann alle 4 Std"],
  ]) {
    const option = document.createElement("option");
    option.value = value!;
    option.textContent = caption!;
    select.appendChild(option);
  }
  root.appendChild(select);

  const button = el("button", "primary", "Liga anlegen") as HTMLButtonElement;
  button.onclick = async () => {
    const names = input.value.split(/[,\s]+/).map((n) => n.trim()).filter(Boolean);
    if (names.length < 2) { store.note = "Mindestens zwei Namen."; render(); return; }
    button.disabled = true;
    const [build, interval] = select.value.split("|").map(Number);
    await createLeague(names, build!, interval!);
  };
  root.appendChild(button);
}

function renderClaim(root: HTMLElement) {
  root.appendChild(el("h1", "title", "Welcher Verein gehört dir?"));
  const free = store.clubs.filter((c) => !c.ownerId && !c.isBot);
  if (free.length === 0) {
    root.appendChild(el("p", "lead", "Alle Vereine sind vergeben."));
    return;
  }
  for (const club of free) {
    const button = el("button", "primary", club.name) as HTMLButtonElement;
    button.onclick = () => void claimClub(club.id);
    root.appendChild(button);
  }
}

function renderMarket(root: HTMLElement) {
  const club = myClub();
  if (!club) return;
  const owned = new Set(store.clubs.flatMap((c) => c.players));
  const free = PLAYERS.filter((p) => !owned.has(p.id)).sort((a, b) => b.o - a.o);
  const shown = free.slice(0, 60);

  const budget = cashOf(club) - committed(club.id);
  root.appendChild(text(el("p", "label"),
    `${free.length} frei · ${money(Math.max(0, budget))} ungebunden`));
  // Einmal erklären reicht — auf jeder Karte wäre es Tapete
  root.appendChild(el("p", "hint",
    "Gib dein Maximum ein. Gezahlt wird nur ein Schritt über dem Zweitbesten — "
    + "gebunden ist trotzdem dein Maximum."));

  for (const player of shown) {
    const view = auctionView(player.id, store.bids);
    const card = el("div", "card");
    const head = el("div", "row");
    head.appendChild(el("strong", "", player.n));
    head.appendChild(el("span", "pos", player.p));
    head.appendChild(el("span", "dim", `${player.o} OVR · ${player.a} J.`));
    card.appendChild(head);

    const leader = view.leaderClubId
      ? store.clubs.find((c) => c.id === view.leaderClubId)?.name ?? "?"
      : null;
    card.appendChild(text(el("div", "dim"), leader
      ? `${money(view.displayPrice)} · ${leader}${view.leaderClubId === club.id ? " (du)" : ""}`
      : `Noch kein Gebot · ab ${money(minPriceOf(player))}`));

    const mine = store.bids[club.id]?.[player.id];
    if (mine) card.appendChild(text(el("div", "mine"), `Dein Maximum: ${money(mine)}`));

    const row = el("div", "row");
    const floor = view.leaderClubId ? nextStep(view.displayPrice) : minPriceOf(player);
    const input = field(`bid-${player.id}`, toField(floor), true);
    const wrap = el("div", "field");
    wrap.appendChild(input);
    wrap.appendChild(el("span", "affix", "Mio"));
    row.appendChild(wrap);

    const bid = el("button", "primary small", "Bieten") as HTMLButtonElement;
    bid.onclick = async () => {
      const parsed = parseAmount(input.value);
      if (!parsed.ok) { store.note = amountProblem(parsed.reason); render(); return; }
      const amount = parsed.euros;
      if (amount < floor) {
        store.note = `${money(amount)} ist zu wenig — mindestens ${money(floor)}.`;
        render(); return;
      }
      const available = cashOf(club) - committed(club.id) + (mine ?? 0);
      if (amount > available) {
        store.note =
          `${money(amount)} übersteigt dein ungebundenes Geld (${money(available)}).`;
        render(); return;
      }
      bid.disabled = true;
      drafts.delete(`bid-${player.id}`);
      await placeBid(player.id, amount);
    };
    row.appendChild(bid);
    card.appendChild(row);

    // Sofort zeigen, was verstanden wurde — raten muss hier niemand
    const echo = el("div", "echo");
    const reflect = () => {
      const parsed = parseAmount(input.value);
      if (!parsed.ok) {
        echo.textContent = parsed.reason === "empty" ? "" : amountProblem(parsed.reason);
        echo.classList.toggle("bad", parsed.reason !== "empty");
        return;
      }
      const tooLow = parsed.euros < floor;
      echo.classList.toggle("bad", tooLow);
      echo.textContent = tooLow
        ? `${money(parsed.euros)} — zu wenig, mindestens ${money(floor)}`
        : `Dein Maximum: ${money(parsed.euros)}`;
    };
    input.addEventListener("input", reflect);
    reflect();
    card.appendChild(echo);

    root.appendChild(card);
  }
}

function renderSquad(root: HTMLElement) {
  const club = myClub();
  if (!club) return;
  const players = club.players.map((id) => BY_ID.get(id)!).filter(Boolean)
    .sort((a, b) => b.o - a.o);

  root.appendChild(text(el("p", "label"),
    `${players.length} Spieler · Minimum ${SQUAD_MINIMUM}`));
  if (players.length === 0) {
    root.appendChild(el("p", "lead", "Noch leer. Hol dir Spieler auf dem Markt."));
    return;
  }
  for (const player of players) {
    const card = el("div", "card tight");
    const row = el("div", "row");
    row.appendChild(el("strong", "", player.n));
    row.appendChild(el("span", "pos", player.p));
    row.appendChild(el("span", "dim", `${player.o} OVR`));
    card.appendChild(row);
    root.appendChild(card);
  }
}

function renderTable(root: HTMLElement) {
  const rows = standings(store.clubs, store.results);
  const table = el("table", "table");
  const header = el("tr");
  for (const label of ["", "Verein", "Sp", "Tore", "Pkt"]) header.appendChild(el("th", "", label));
  table.appendChild(header);
  rows.forEach((row, index) => {
    const tr = el("tr", row.clubId === store.myClubId ? "me" : "");
    tr.appendChild(el("td", "dim", String(index + 1)));
    tr.appendChild(el("td", "", row.name));
    tr.appendChild(el("td", "dim", String(row.played)));
    tr.appendChild(el("td", "dim", `${row.goals}:${row.against}`));
    tr.appendChild(el("td", "", String(row.points)));
    table.appendChild(tr);
  });
  root.appendChild(table);
}

/** Macht aus einem Ereignis den Satz, den die Textbausteine dafür vorsehen */
function tickerLine(match: MatchRecord, event: MatchRecord["events"][number]): string {
  return sentence(event.textKey, {
    ...event.payload,
    minute: event.minute,
    player: event.playerName ?? null,
    // Je nach Schlüssel ist der zweite Spieler Vorbereiter, Torwart oder
    // der Ausgewechselte — die Vorlage entscheidet, welcher Name sie braucht
    assist: event.secondaryPlayerName ?? null,
    keeper: event.secondaryPlayerName ?? null,
  }, {
    templates: TICKER_TEMPLATES, words: TICKER_WORDS,
    seed: hashSeed("ticker", match.id, event.sequence),
  })
    // Manche Vorlagen nennen die Minute selbst. In der Liste steht sie schon
    // links, also wäre sie zweimal da.
    .replace(new RegExp(`^${event.minute}\\. Minute:\\s*`), "");
}

function renderTicker(root: HTMLElement, match: MatchRecord) {
  const name = (id: string) => store.clubs.find((c) => c.id === id)?.name ?? "?";

  const back = el("button", "back", "← Zurück zu den Spielen");
  back.onclick = () => { store.openMatch = null; render(); };
  root.appendChild(back);

  const head = el("div", "card");
  const row = el("div", "row");
  row.appendChild(el("span", "", name(match.home)));
  row.appendChild(el("strong", "score big", `${match.hg} : ${match.ag}`));
  row.appendChild(el("span", "", name(match.away)));
  head.appendChild(row);
  head.appendChild(el("div", "dim", `Spieltag ${match.matchday}`));
  root.appendChild(head);

  if (match.events.length === 0) {
    root.appendChild(el("p", "lead",
      "Kein Spielbericht — eine Mannschaft konnte keine elf Spieler stellen."));
    return;
  }

  const list = el("div", "ticker");
  for (const event of [...match.events].sort((a, b) => a.sequence - b.sequence)) {
    const line = el("div", `tick ${event.type}`);
    line.appendChild(el("span", "minute", event.minute > 0 ? `${event.minute}'` : ""));
    line.appendChild(el("span", "said", tickerLine(match, event)));
    list.appendChild(line);
  }
  root.appendChild(list);
}

function renderResults(root: HTMLElement) {
  if (store.results.length === 0) {
    root.appendChild(el("p", "lead", "Noch nichts gespielt."));
    return;
  }
  const byDay = new Map<number, MatchRecord[]>();
  for (const match of store.results) {
    byDay.set(match.matchday, [...(byDay.get(match.matchday) ?? []), match]);
  }
  const name = (id: string) => store.clubs.find((c) => c.id === id)?.name ?? "?";
  for (const day of [...byDay.keys()].sort((a, b) => b - a)) {
    root.appendChild(el("p", "label", `Spieltag ${day}`));
    for (const match of byDay.get(day)!) {
      const card = el("button", "card tight tappable");
      const row = el("div", "row");
      row.appendChild(el("span", "", name(match.home)));
      row.appendChild(el("strong", "score", `${match.hg} : ${match.ag}`));
      row.appendChild(el("span", "", name(match.away)));
      card.appendChild(row);
      card.appendChild(el("div", "dim", match.events.length > 0
        ? `${match.events.length} Szenen — antippen` : "kampflos"));
      card.onclick = () => { store.openMatch = match.id; render(); };
      root.appendChild(card);
    }
  }
}

function countdown(target: number): string {
  const seconds = Math.max(0, Math.round((target - Date.now()) / 1000));
  const m = Math.floor(seconds / 60), s = seconds % 60;
  return m > 0 ? `${m} Min ${s} Sek` : `${s} Sek`;
}

function render(): void {
  const root = $("#app");

  // Wer gerade tippt, soll weitertippen können: Feld und Schreibmarke werden
  // über den Neuaufbau gerettet. Ohne das springt auf dem Handy die Tastatur zu.
  const active = document.activeElement as HTMLInputElement | null;
  const activeId = active && root.contains(active) ? active.id : "";
  const start = activeId ? active!.selectionStart : null;
  const end = activeId ? active!.selectionEnd : null;

  root.textContent = "";

  if (!db || !user) {
    root.appendChild(el("p", "lead", "Verbinde…"));
    return;
  }
  if (!store.state) { renderSetup(root); restoreFocus(activeId, start, end); return; }
  if (!store.myClubId) { renderClaim(root); restoreFocus(activeId, start, end); return; }

  const club = myClub()!;
  const header = el("header", "head");
  header.appendChild(el("strong", "", club.name));
  header.appendChild(text(el("span", "dim"),
    `${money(cashOf(club) - committed(club.id))} frei`));
  root.appendChild(header);

  const state = store.state;
  const banner = el("div", "banner");
  if (state.phase === "build") {
    banner.textContent = `Aufbauphase — Markt schließt in ${countdown(state.nextDueAt)}`;
  } else if (state.phase === "done") {
    banner.textContent = "Saison beendet";
  } else {
    banner.textContent =
      `Spieltag ${state.matchday} von ${MATCHDAYS} — nächster in ${countdown(state.nextDueAt)}`;
  }
  root.appendChild(banner);

  if (store.note) {
    const note = el("div", "note", store.note);
    note.onclick = () => { store.note = ""; render(); };
    root.appendChild(note);
  }

  const body = el("div", "body");
  root.appendChild(body);
  const open = store.openMatch
    ? store.results.find((m) => m.id === store.openMatch) ?? null
    : null;
  if (store.tab === "markt") renderMarket(body);
  else if (store.tab === "kader") renderSquad(body);
  else if (store.tab === "tabelle") renderTable(body);
  else if (open) renderTicker(body, open);
  else renderResults(body);

  const nav = el("nav", "nav");
  for (const [key, label] of [
    ["markt", "Markt"], ["kader", "Kader"],
    ["tabelle", "Tabelle"], ["ergebnisse", "Spiele"],
  ] as const) {
    const button = el("button", store.tab === key ? "tab on" : "tab", label);
    button.onclick = () => { store.tab = key; store.openMatch = null; render(); };
    nav.appendChild(button);
  }
  root.appendChild(nav);

  restoreFocus(activeId, start, end);
}

function restoreFocus(id: string, start: number | null, end: number | null): void {
  if (!id) return;
  const next = document.getElementById(id) as HTMLInputElement | null;
  if (!next) return;
  next.focus({ preventScroll: true });
  if (start === null) return;
  try { next.setSelectionRange(start, end ?? start); } catch { /* nicht jedes Feld kann das */ }
}

// ------------------------------------------------------------------ Anbindung

/**
 * Speicher im Arbeitsspeicher, nur für `?demo=1`.
 *
 * Damit lässt sich die Seite ohne Anmeldung ansehen und prüfen — der Stand
 * ist nach dem Neuladen weg, was für eine Vorschau genau richtig ist.
 */
function memoryDb() {
  const docs = new Map<string, any>();
  const listeners: (() => void)[] = [];
  const fire = () => listeners.forEach((fn) => fn());
  const snapOf = (path: string) => ({
    exists: docs.has(path), data: () => docs.get(path),
  });
  return {
    doc: (path: string) => ({
      get: async () => snapOf(path),
      set: async (value: any) => { docs.set(path, value); fire(); },
      update: async (value: any) => {
        docs.set(path, { ...(docs.get(path) ?? {}), ...value }); fire();
      },
      onSnapshot: (fn: any) => {
        const run = () => fn(snapOf(path));
        listeners.push(run); run();
      },
    }),
    collection: (prefix: string) => ({
      onSnapshot: (fn: any) => {
        const run = () => fn({
          docs: [...docs.entries()]
            .filter(([key]) => key.startsWith(prefix + "/"))
            .map(([, value]) => ({ data: () => value })),
        });
        listeners.push(run); run();
      },
    }),
  };
}

/** Stellt nur die Uhr in der Standzeile weiter, ohne die Seite anzufassen. */
function tickBanner(): void {
  const banner = document.querySelector(".banner");
  const state = store.state;
  if (!banner || !state) return;
  if (state.phase === "build") {
    banner.textContent = `Aufbauphase — Markt schließt in ${countdown(state.nextDueAt)}`;
  } else if (state.phase === "running") {
    banner.textContent =
      `Spieltag ${state.matchday} von ${MATCHDAYS} — nächster in ${countdown(state.nextDueAt)}`;
  }
}

async function boot(): Promise<void> {
  render();
  if (location.search.includes("demo")) {
    db = memoryDb();
    user = { id: async () => "demo-user" };
  } else {
    db = await (window as any).claude?.use?.("db");
    user = await (window as any).claude?.use?.("user");
  }
  if (!db || !user) {
    $("#app").textContent = "";
    $("#app").appendChild(el("p", "lead",
      "Dieses Spiel braucht einen angemeldeten Claude-Zugang. Öffne den Link in deinem Browser und melde dich an."));
    return;
  }
  store.myUserId = await user.id();

  db.doc("league/state").onSnapshot((snap: any) => {
    store.state = snap.exists ? (snap.data() as LeagueState) : null;
    render(); void advanceIfDue();
  });

  db.collection("clubs").onSnapshot((snap: any) => {
    store.clubs = snap.docs.map((d: any) => d.data() as Club);
    store.myClubId = store.clubs.find((c) => c.ownerId === store.myUserId)?.id ?? null;
    render();
  });

  db.collection("bids").onSnapshot((snap: any) => {
    const book: BidBook = {};
    for (const doc of snap.docs) {
      const value = doc.data() as { clubId: string; bids: Record<string, number> };
      if (value?.clubId) book[value.clubId] = value.bids ?? {};
    }
    store.bids = book;
    render();
  });

  db.collection("results").onSnapshot((snap: any) => {
    store.results = snap.docs.flatMap((d: any) => (d.data() as any).matches ?? []);
    render();
  });

  // Die Uhr läuft weiter, auch wenn niemand etwas anfasst. Hier nur den Text
  // der Standzeile austauschen statt die Seite neu zu bauen: Ein Neuaufbau im
  // Sekundentakt zerstört jedes Eingabefeld, an dem gerade jemand tippt.
  setInterval(() => { tickBanner(); void advanceIfDue(); }, 1000);
}

void boot();
