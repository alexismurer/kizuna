// Card poker in rounds: a hand of 8, play up to 5 cards that go together (same
// series or same genre). Each round has a target to reach before the plays run
// out; clearing it earns a perk. A play scores the combo's points plus a bonus
// from the power of the cards that make it (power ÷ 10 × the combo's mult).
import type { Rarity } from "@/lib/game/types";
import { rng, shuffle } from "../rng";
import type { Genre } from "../server";
import { drawOffer, PERKS, type Perk, type PerkId } from "./perks";

export type PkCard = { id: number; name: string; rarity: Rarity; imageUrl: string | null; series: string; seriesId: number; genre: Genre; pow: number };
export type HandName =
  | "five_of_a_series"
  | "four_of_a_kind"
  | "flush"
  | "full_house"
  | "three_of_a_kind"
  | "two_pairs"
  | "pair"
  | "high_card";

// points: what the combo is worth; mult: how much the cards' power counts in it
export const HANDS: Record<HandName, { points: number; mult: number }> = {
  five_of_a_series: { points: 520, mult: 5 },
  four_of_a_kind: { points: 150, mult: 3 },
  flush: { points: 80, mult: 2.5 },
  full_house: { points: 56, mult: 2 },
  three_of_a_kind: { points: 32, mult: 1.5 },
  two_pairs: { points: 14, mult: 1.2 },
  pair: { points: 7, mult: 1 },
  high_card: { points: 2, mult: 1 },
};
export const HAND_ORDER = Object.keys(HANDS) as HandName[];

// tuned with scripts/hand-sim.ts: clear rates about 92% / 59% / 29% of all games
export const TUNE = { rounds: 3, handSize: 8, plays: 4, swaps: 3, targets: [260, 440, 560] as [number, number, number], leftoverPerPlay: 12 };

export type Eval = { hand: HandName; points: number; bonus: number; scoring: PkCard[]; score: number };
export type Played = { round: number; hand: HandName; score: number; cardIds: number[] };
export type PkState = {
  v: 2;
  seed: number;
  base: PkCard[];
  next: number;
  hand: PkCard[];
  round: number;
  target: number;
  roundScore: number;
  handsLeft: number;
  discardsLeft: number;
  score: number;
  played: Played[];
  perks: Perk[];
  offer: Perk[] | null;
  cleared: number;
  over: boolean;
};
// the state of a run started before rounds existed
export type LegacyState = { deck: PkCard[]; next: number; hand: PkCard[]; handsLeft: number; discardsLeft: number; score: number; played: { hand: HandName; score: number; cards: PkCard[] }[]; over: boolean };
export type PkView = {
  v: 2;
  hand: PkCard[];
  round: number;
  rounds: number;
  target: number;
  roundScore: number;
  handsLeft: number;
  discardsLeft: number;
  score: number;
  played: { round: number; hand: HandName; score: number }[];
  perks: Perk[];
  offer: Perk[] | null;
  cleared: number;
  over: boolean;
  deckLeft: number;
};

const fail = (): never => {
  throw new Error("invalid_action");
};

const has = (perks: Perk[], id: PerkId) => perks.some((p) => p.id === id);
const RARE_UP = new Set<Rarity>(["rare", "epic", "legendary", "mythic"]);

function groups(cards: PkCard[]): PkCard[][] {
  const by = new Map<number, PkCard[]>();
  for (const c of cards) by.set(c.seriesId, [...(by.get(c.seriesId) ?? []), c]);
  return [...by.values()].sort((a, b) => b.length - a.length);
}

const isFlush = (cards: PkCard[]) => cards.length === 5 && cards.every((c) => c.genre === cards[0].genre);

// the best hand the selected cards make
export function evaluate(cards: PkCard[], perks: Perk[] = []): Eval {
  const g = groups(cards);
  const pick = (hand: HandName, scoring: PkCard[]): Eval => {
    const { mult } = HANDS[hand];
    const points = HANDS[hand].points * (has(perks, "pairs_x2") && (hand === "pair" || hand === "two_pairs") ? PERKS.pairs_x2.value : 1);
    const rare = has(perks, "rare_bonus") ? PERKS.rare_bonus.value : 1;
    const bonus = Math.round((scoring.reduce((t, c) => t + c.pow * (RARE_UP.has(c.rarity) ? rare : 1), 0) / 10) * mult);
    let score = points + bonus;
    const boost = perks.find((p) => p.id === "genre_boost");
    if (boost && scoring.length > 0 && scoring.every((c) => c.genre === boost.genre)) score = Math.round(score * PERKS.genre_boost.value);
    return { hand, points, bonus, scoring, score };
  };
  if (g[0]?.length === 5) return pick("five_of_a_series", cards);
  if (g[0]?.length === 4) return pick("four_of_a_kind", g[0]);
  if (isFlush(cards)) return pick("flush", cards);
  if (g[0]?.length === 3 && g[1]?.length === 2) return pick("full_house", cards);
  if (g[0]?.length === 3) return pick("three_of_a_kind", g[0]);
  if (g[0]?.length === 2 && g[1]?.length === 2) return pick("two_pairs", [...g[0], ...g[1]]);
  if (g[0]?.length === 2) return pick("pair", g[0]);
  const strongest = [...cards].sort((a, b) => b.pow - a.pow)[0];
  return pick("high_card", strongest ? [strongest] : []);
}

const handSize = (perks: Perk[]) => (has(perks, "big_hand") ? PERKS.big_hand.value : TUNE.handSize);

// the round's shuffled deck: rebuilt from the seed instead of stored in the run
const pile = (s: Pick<PkState, "base" | "seed" | "round">) => shuffle(s.base, rng(s.seed + s.round));

function refill(s: PkState, hand: PkCard[]): Pick<PkState, "hand" | "next"> {
  const more = pile(s).slice(s.next, s.next + Math.max(0, handSize(s.perks) - hand.length));
  return { hand: [...hand, ...more], next: s.next + more.length };
}

// reshuffle the whole deck and deal a fresh hand for the round
function startRound(s: PkState, round: number): PkState {
  const next: PkState = {
    ...s,
    next: 0,
    hand: [],
    round,
    target: TUNE.targets[round - 1],
    roundScore: 0,
    handsLeft: TUNE.plays + (has(s.perks, "extra_play") ? PERKS.extra_play.value : 0),
    discardsLeft: TUNE.swaps + (has(s.perks, "extra_swaps") ? PERKS.extra_swaps.value : 0),
    offer: null,
  };
  return { ...next, ...refill(next, []) };
}

export function startPoker(base: PkCard[], seed: number): PkState {
  const s: PkState = { v: 2, seed, base, next: 0, hand: [], round: 1, target: 0, roundScore: 0, handsLeft: 0, discardsLeft: 0, score: 0, played: [], perks: [], offer: null, cleared: 0, over: false };
  return startRound(s, 1);
}

function checkPick(s: PkState, idx: number[]) {
  if (s.over || s.offer || !Array.isArray(idx) || idx.length < 1 || idx.length > 5) return fail();
  if (new Set(idx).size !== idx.length) return fail();
  if (!idx.every((i) => Number.isInteger(i) && i >= 0 && i < s.hand.length)) return fail();
}

export function play(s: PkState, idx: number[]): PkState {
  checkPick(s, idx);
  const cards = idx.map((i) => s.hand[i]);
  const e = evaluate(cards, s.perks);
  const rest = s.hand.filter((_, i) => !idx.includes(i));
  const handsLeft = s.handsLeft - 1;
  const roundScore = s.roundScore + e.score;
  const next: PkState = { ...s, ...refill(s, rest), handsLeft, roundScore, score: s.score + e.score, played: [...s.played, { round: s.round, hand: e.hand, score: e.score, cardIds: cards.map((c) => c.id) }] };
  if (roundScore >= s.target) {
    const done = { ...next, score: next.score + handsLeft * TUNE.leftoverPerPlay, cleared: s.cleared + 1 };
    if (s.round >= TUNE.rounds) return { ...done, over: true };
    return { ...done, offer: drawOffer(s.base, s.perks, rng(s.seed + 100 + s.round)) };
  }
  return { ...next, over: handsLeft === 0 || next.hand.length === 0 };
}

export function discard(s: PkState, idx: number[]): PkState {
  checkPick(s, idx);
  if (s.discardsLeft < 1) return fail();
  const rest = s.hand.filter((_, i) => !idx.includes(i));
  const next = { ...s, ...refill(s, rest), discardsLeft: s.discardsLeft - 1 };
  return { ...next, over: next.hand.length === 0 };
}

export function pickPerk(s: PkState, i: number): PkState {
  if (s.over || !s.offer || !Number.isInteger(i) || i < 0 || i >= s.offer.length) return fail();
  return startRound({ ...s, perks: [...s.perks, s.offer[i]] }, s.round + 1);
}

// a run saved before rounds existed (no `v`): it can be shown, not played
export const isLegacyPoker = (s: PkState | LegacyState): s is LegacyState => !("v" in s);

export function pokerView(s: PkState | LegacyState): PkView {
  if (!("v" in s)) {
    return {
      v: 2,
      hand: s.hand,
      round: 1,
      rounds: TUNE.rounds,
      target: 0,
      roundScore: s.score,
      handsLeft: s.handsLeft,
      discardsLeft: s.discardsLeft,
      score: s.score,
      played: s.played.map((p) => ({ round: 1, hand: p.hand, score: p.score })),
      perks: [],
      offer: null,
      cleared: 0,
      over: s.over,
      deckLeft: s.deck.length - s.next,
    };
  }
  return {
    v: 2,
    hand: s.hand,
    round: s.round,
    rounds: TUNE.rounds,
    target: s.target,
    roundScore: s.roundScore,
    handsLeft: s.handsLeft,
    discardsLeft: s.discardsLeft,
    score: s.score,
    played: s.played.map((p) => ({ round: p.round, hand: p.hand, score: p.score })),
    perks: s.perks,
    offer: s.offer,
    cleared: s.cleared,
    over: s.over,
    deckLeft: s.base.length - s.next,
  };
}

// The best hand of each kind among the cards in hand (the practice game's help).
export function bestHands(hand: PkCard[], perks: Perk[], top = 3): { hand: HandName; score: number; idx: number[] }[] {
  const best = new Map<HandName, { hand: HandName; score: number; idx: number[] }>();
  const n = hand.length;
  for (let mask = 1; mask < 1 << n; mask++) {
    const idx: number[] = [];
    for (let i = 0; i < n; i++) if (mask & (1 << i)) idx.push(i);
    if (idx.length > 5) continue;
    const e = evaluate(idx.map((i) => hand[i]), perks);
    // only the cards that score: a kicker adds nothing
    const scoringIdx = idx.filter((i) => e.scoring.includes(hand[i]));
    if (scoringIdx.length !== idx.length) continue;
    const cur = best.get(e.hand);
    if (!cur || e.score > cur.score) best.set(e.hand, { hand: e.hand, score: e.score, idx });
  }
  return [...best.values()].filter((b) => b.hand !== "high_card").sort((a, b) => b.score - a.score).slice(0, top);
}
