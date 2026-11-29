import { ROWS, type DeckCard, type DuelCard, type Row, type TacticCard, type UnitCard } from "./cards";

export type Side = 0 | 1;
export const other = (s: Side): Side => (s === 0 ? 1 : 0);

export const HAND_SIZE = 10;
export const REDRAWS = 2;
export const LIVES = 2;
// Kizuna bond tops out here, so a deck built from one series can't snowball
export const BOND_MAX = 3;
// how many cards a Gather call can bring in from the deck
export const GATHER_MAX = 2;

// the strongest card of a deck, shown as the player's portrait
export type Captain = { name: string; imageUrl: string | null; rarity: UnitCard["rarity"] };

export type PlayerState = {
  name: string;
  captain: Captain | null;
  hand: DuelCard[];
  deck: DuelCard[];
  discard: UnitCard[];
  rows: [UnitCard[], UnitCard[], UnitCard[]];
  horns: [boolean, boolean, boolean];
  passed: boolean;
  lives: number;
  redraws: number;
  ready: boolean;
};

export type LogEntry =
  // via: how a unit got there without being played from the hand; spy: it went to the other side
  | { kind: "play"; side: Side; card: string; row?: Row; tactic?: TacticCard["tactic"]; via?: "gather" | "revive"; spy?: true }
  | { kind: "pass"; side: Side }
  // side: who burned; cards is empty when the burn found nothing to destroy
  // by: the card whose ability did it (a Finisher, a Healer, a Gatherer)
  | { kind: "destroy"; side: Side; cards: string[]; by?: string }
  | { kind: "revive"; side: Side; card: string; by: string }
  | { kind: "muster"; side: Side; count: number; cards: string[]; by: string }
  | { kind: "decoy"; side: Side; card: string }
  | { kind: "draw"; side: Side; count: number }
  | { kind: "round"; round: number; scores: [number, number]; winner: Side | null };

export type RoundResult = { scores: [number, number]; winner: Side | null };

export type GameState = {
  players: [PlayerState, PlayerState];
  weather: [boolean, boolean, boolean];
  phase: "redraw" | "play" | "over";
  turn: Side;
  round: number;
  starter: Side;
  rounds: RoundResult[];
  // the match winner once phase is "over" (null = draw)
  winner: Side | null;
  log: LogEntry[];
  seed: number;
  // Healers (by name) waiting for the player whose turn it is to pick who comes back
  // (the turn doesn't move on until every one is settled)
  revives?: string[];
};

export type Action =
  | { type: "redraw"; uid: string }
  | { type: "ready" }
  // target: the unit a Decoy takes back (from your rows)
  | { type: "play"; uid: string; row?: Row; target?: string }
  // a Healer on the board brings this fallen unit back
  | { type: "revive"; target: string }
  | { type: "pass" };

export class DuelError extends Error {}

// mulberry32: a tiny seeded random, kept in the state so a match replays the same way
function next(state: GameState): number {
  let t = (state.seed = (state.seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function shuffle<T>(state: GameState, list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(next(state) * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function newPlayer(name: string, deck: DuelCard[]): PlayerState {
  const best = deck
    .filter((c): c is UnitCard => c.kind === "unit")
    .sort((a, b) => b.base - a.base || Number(b.hero) - Number(a.hero))[0];
  return {
    name,
    captain: best ? { name: best.name, imageUrl: best.imageUrl, rarity: best.rarity } : null,
    hand: [],
    deck,
    discard: [],
    rows: [[], [], []],
    horns: [false, false, false],
    passed: false,
    lives: LIVES,
    redraws: REDRAWS,
    ready: false,
  };
}

export function createGame(opts: { decks: [DeckCard[], DeckCard[]]; names: [string, string]; seed: number }): GameState {
  const state: GameState = {
    players: [
      newPlayer(opts.names[0], opts.decks[0].map((c, i) => ({ ...c, uid: `a${i}` }) as DuelCard)),
      newPlayer(opts.names[1], opts.decks[1].map((c, i) => ({ ...c, uid: `b${i}` }) as DuelCard)),
    ],
    weather: [false, false, false],
    phase: "redraw",
    turn: 0,
    round: 1,
    starter: 0,
    rounds: [],
    winner: null,
    log: [],
    seed: opts.seed | 0,
  };
  for (const p of state.players) {
    shuffle(state, p.deck);
    p.hand = p.deck.splice(0, HAND_SIZE);
  }
  state.starter = state.turn = next(state) < 0.5 ? 0 : 1;
  return state;
}

// ---------- scoring ----------

// What makes up a unit's strength on the board: (base, or 1 in weather) + bond + cheer, doubled by a horn.
export type StrengthParts = { base: number; weather: boolean; bond: number; cheer: number; horn: boolean; total: number };

export function strengthParts(state: GameState, side: Side, row: Row, unit: UnitCard): StrengthParts {
  if (unit.decoy || unit.hero) {
    const base = unit.decoy ? 0 : unit.base;
    return { base, weather: false, bond: 0, cheer: 0, horn: false, total: base };
  }
  const p = state.players[side];
  const units = p.rows[row];
  const weather = state.weather[row];
  // Kizuna bond: +1 for each other unit of the same series on this side, up to BOND_MAX
  let kin = 0;
  for (const r of ROWS) for (const u of p.rows[r]) if (u !== unit && u.seriesId === unit.seriesId) kin += 1;
  const bond = Math.min(kin, BOND_MAX);
  const cheer = units.filter((u) => u !== unit && u.ability === "morale").length;
  const horn = p.horns[row] || units.some((u) => u !== unit && u.ability === "horn");
  const total = ((weather ? 1 : unit.base) + bond + cheer) * (horn ? 2 : 1);
  return { base: unit.base, weather, bond, cheer, horn, total };
}

export function unitStrength(state: GameState, side: Side, row: Row, unit: UnitCard): number {
  return strengthParts(state, side, row, unit).total;
}

export function rowScore(state: GameState, side: Side, row: Row): number {
  return state.players[side].rows[row].reduce((s, u) => s + unitStrength(state, side, row, u), 0);
}

export function score(state: GameState, side: Side): number {
  return ROWS.reduce<number>((s, r) => s + rowScore(state, side, r), 0);
}

// ---------- actions ----------

export function apply(prev: GameState, side: Side, action: Action): GameState {
  if (prev.phase === "over") throw new DuelError("over");
  const state = structuredClone(prev);
  const me = state.players[side];

  if (state.phase === "redraw") {
    if (me.ready) throw new DuelError("waiting");
    if (action.type === "redraw") {
      if (me.redraws <= 0) throw new DuelError("noRedraws");
      const i = me.hand.findIndex((c) => c.uid === action.uid);
      if (i < 0) throw new DuelError("notInHand");
      if (!me.deck.length) throw new DuelError("emptyDeck");
      const [old] = me.hand.splice(i, 1, me.deck.shift()!);
      me.deck.splice(Math.floor(next(state) * (me.deck.length + 1)), 0, old);
      me.redraws -= 1;
      if (me.redraws === 0) me.ready = true;
    } else if (action.type === "ready") {
      me.ready = true;
    } else throw new DuelError("redrawPhase");
    if (state.players.every((p) => p.ready)) {
      state.phase = "play";
      skipEmpty(state);
    }
    return state;
  }

  if (state.turn !== side) throw new DuelError("notYourTurn");
  if (state.revives?.length) {
    // a Healer is waiting: nothing else happens until it has picked
    if (action.type !== "revive") throw new DuelError("pickRevive");
    const target = reviveTargets(state, side).find((u) => u.uid === action.target);
    if (!target) throw new DuelError("pickTarget");
    const by = state.revives.shift()!;
    me.discard.splice(me.discard.indexOf(target), 1);
    state.log.push({ kind: "revive", side, card: target.name, by });
    playUnit(state, side, target, "revive");
  } else if (action.type === "pass") {
    me.passed = true;
    state.log.push({ kind: "pass", side });
  } else if (action.type === "play") {
    const i = me.hand.findIndex((c) => c.uid === action.uid);
    if (i < 0) throw new DuelError("notInHand");
    const card = me.hand[i];
    if (card.kind === "hidden") throw new DuelError("notInHand");
    if (card.kind === "tactic" && card.tactic === "horn") {
      if (action.row === undefined) throw new DuelError("pickRow");
      if (me.horns[action.row]) throw new DuelError("hornTaken");
    }
    if (card.kind === "tactic" && card.tactic === "decoy") {
      const targets = decoyTargets(state, side);
      if (!targets.length) throw new DuelError("noDecoyTarget");
      if (!targets.some((u) => u.uid === action.target)) throw new DuelError("pickTarget");
    }
    me.hand.splice(i, 1);
    if (card.kind === "unit") playUnit(state, side, card);
    else playTactic(state, side, card, action.row, action.target);
  } else throw new DuelError("playPhase");

  // Healers still waiting for a pick keep the turn (unless nobody is left to bring back)
  if (state.revives?.length && reviveTargets(state, side).length) return state;
  state.revives = [];
  advance(state);
  return state;
}

// fallen units a Healer can bring back (heroes stay down)
export function reviveTargets(state: GameState, side: Side): UnitCard[] {
  return state.players[side].discard.filter((u) => !u.hero && !u.decoy);
}

// units a Decoy can take back into the hand: any non-hero on your side, an enemy Infiltrator too
export function decoyTargets(state: GameState, side: Side): UnitCard[] {
  return state.players[side].rows.flat().filter((u) => !u.hero && !u.decoy);
}

// Plays a unit and its ability, however it arrived (hand, Gather or Healer)
function playUnit(state: GameState, side: Side, card: UnitCard, via?: "gather" | "revive") {
  const me = state.players[side];
  const foe = state.players[other(side)];
  state.log.push({ kind: "play", side, card: card.name, row: card.row, ...(via && { via }), ...(card.ability === "spy" && { spy: true as const }) });

  if (card.ability === "spy") {
    foe.rows[card.row].push(card);
    const drawn = me.deck.splice(0, 2);
    me.hand.push(...drawn);
    if (drawn.length) state.log.push({ kind: "draw", side, count: drawn.length });
    return;
  }
  me.rows[card.row].push(card);

  if (card.ability === "scorch") {
    // Finisher: hits the enemy's matching row when it totals 10 or more
    if (rowScore(state, other(side), card.row) >= 10) {
      burn(state, side, [[other(side), card.row]], card.name);
    }
  } else if (card.ability === "muster") {
    // the next GATHER_MAX cards of the series in the deck join and use their own ability:
    // a gathered Infiltrator crosses over and draws, a gathered Gatherer calls 2 more
    const isKin = (c: DuelCard): c is UnitCard => c.kind === "unit" && c.seriesId === card.seriesId;
    const kin = me.deck.filter(isKin).slice(0, GATHER_MAX);
    if (kin.length) {
      me.deck = me.deck.filter((c) => !kin.includes(c as UnitCard));
      state.log.push({ kind: "muster", side, count: kin.length, cards: kin.map((k) => k.name), by: card.name });
      for (const k of kin) playUnit(state, side, k, "gather");
    }
  } else if (card.ability === "medic") {
    // the player picks who comes back with a "revive" action
    if (reviveTargets(state, side).length) (state.revives ??= []).push(card.name);
  }
}

function playTactic(state: GameState, side: Side, card: TacticCard, row?: Row, target?: string) {
  state.log.push({ kind: "play", side, card: card.tactic, tactic: card.tactic, row });
  switch (card.tactic) {
    case "frost":
      state.weather[0] = true;
      break;
    case "fog":
      state.weather[1] = true;
      break;
    case "storm":
      state.weather[2] = true;
      break;
    case "clear":
      state.weather = [false, false, false];
      break;
    case "horn":
      state.players[side].horns[row!] = true;
      break;
    case "burn":
      // only the opponent's side burns
      burn(state, side, ROWS.map((r): [Side, Row] => [other(side), r]));
      break;
    case "decoy": {
      // the unit leaves the board for your hand (play it again later, ability and all)
      // and the Decoy takes its place, worth 0 until the end of the round
      const me = state.players[side];
      const r = ROWS.find((x) => me.rows[x].some((u) => u.uid === target))!;
      const unit = me.rows[r].find((u) => u.uid === target)!;
      me.rows[r] = me.rows[r].map((u) => (u === unit ? decoyUnit(card.uid, r) : u));
      me.hand.push(unit);
      state.log.push({ kind: "decoy", side, card: unit.name });
      break;
    }
  }
}

// the stand-in a played Decoy leaves on the board
function decoyUnit(uid: string, row: Row): UnitCard {
  return { kind: "unit", uid, cardId: -1, number: 0, name: "", imageUrl: null, seriesId: -1, seriesTitle: "", rarity: "common", base: 0, row, ability: null, hero: false, decoy: true };
}

// The strongest non-hero unit(s) among the given rows (all ties go). Decoys are never hit.
function burnTargets(state: GameState, where: [Side, Row][]): [Side, Row, UnitCard][] {
  let best = 0;
  const hits: [Side, Row, UnitCard][] = [];
  for (const [s, r] of where) {
    for (const u of state.players[s].rows[r]) {
      if (u.hero || u.decoy) continue;
      const v = unitStrength(state, s, r, u);
      if (v > best) {
        best = v;
        hits.length = 0;
      }
      if (v === best) hits.push([s, r, u]);
    }
  }
  return hits;
}

// The units `side` would destroy by playing this card now (Burn, or a Finisher unit).
export function burnPreview(state: GameState, side: Side, card: DuelCard): UnitCard[] {
  const foe = other(side);
  if (card.kind === "tactic" && card.tactic === "burn") {
    return burnTargets(state, ROWS.map((r): [Side, Row] => [foe, r])).map(([, , u]) => u);
  }
  if (card.kind === "unit" && card.ability === "scorch" && rowScore(state, foe, card.row) >= 10) {
    return burnTargets(state, [[foe, card.row]]).map(([, , u]) => u);
  }
  return [];
}

// Destroys the strongest non-hero unit(s) among the given rows.
// by: the Finisher that did it (a Burn tactic leaves it out)
function burn(state: GameState, side: Side, where: [Side, Row][], by?: string) {
  const hits = burnTargets(state, where);
  for (const [s, r, u] of hits) {
    const rows = state.players[s].rows;
    rows[r] = rows[r].filter((x) => x !== u);
    // a unit falls into the discard of the side it stood on (an Infiltrator joins the opponent's)
    state.players[s].discard.push(u);
  }
  state.log.push({ kind: "destroy", side, cards: hits.map(([, , u]) => u.name), ...(by && { by }) });
}

function advance(state: GameState) {
  const cur = state.turn;
  const foe = other(cur);
  if (state.players[0].passed && state.players[1].passed) return endRound(state);
  state.turn = state.players[foe].passed ? cur : foe;
  skipEmpty(state);
}

// a player with nothing left in hand passes on their own
function skipEmpty(state: GameState) {
  const p = state.players[state.turn];
  if (state.phase === "play" && !p.passed && p.hand.length === 0) {
    p.passed = true;
    state.log.push({ kind: "pass", side: state.turn });
    advance(state);
  }
}

function endRound(state: GameState) {
  const scores: [number, number] = [score(state, 0), score(state, 1)];
  const winner: Side | null = scores[0] === scores[1] ? null : scores[0] > scores[1] ? 0 : 1;
  state.rounds.push({ scores, winner });
  state.log.push({ kind: "round", round: state.round, scores, winner });
  if (winner === null) state.players.forEach((p) => (p.lives -= 1));
  else state.players[other(winner)].lives -= 1;

  for (const p of state.players) {
    for (const r of ROWS) {
      // units go to the discard of the side they stood on, so an Infiltrator ends up in the
      // opponent's pile (theirs to revive); a Decoy is spent and just leaves
      for (const u of p.rows[r]) if (!u.decoy) p.discard.push(u);
      p.rows[r] = [];
    }
    p.horns = [false, false, false];
    p.passed = false;
  }
  state.weather = [false, false, false];

  const [a, b] = state.players;
  if (a.lives <= 0 || b.lives <= 0) {
    state.phase = "over";
    state.winner = a.lives <= 0 && b.lives <= 0 ? null : a.lives <= 0 ? 1 : 0;
    return;
  }
  state.round += 1;
  // the loser of the round starts the next one; after a draw the other player starts
  state.starter = state.turn = winner === null ? other(state.starter) : other(winner);
  skipEmpty(state);
}

// Every action the side could take right now (for the AI and the UI).
export function legalActions(state: GameState, side: Side): Action[] {
  if (state.phase !== "play" || state.turn !== side) return [];
  if (state.revives?.length) return reviveTargets(state, side).map((u): Action => ({ type: "revive", target: u.uid }));
  const me = state.players[side];
  const out: Action[] = [{ type: "pass" }];
  for (const c of me.hand) {
    if (c.kind === "hidden") continue;
    if (c.kind === "tactic" && c.tactic === "horn") {
      for (const r of ROWS) if (!me.horns[r]) out.push({ type: "play", uid: c.uid, row: r });
    } else if (c.kind === "tactic" && c.tactic === "decoy") {
      for (const u of decoyTargets(state, side)) out.push({ type: "play", uid: c.uid, target: u.uid });
    } else out.push({ type: "play", uid: c.uid });
  }
  return out;
}
