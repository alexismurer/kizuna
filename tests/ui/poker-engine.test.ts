import { describe, expect, it } from "vitest";
import { bestHands, discard, evaluate, HANDS, pickPerk, play, pokerView, startPoker, TUNE, type PkCard, type PkState } from "@/lib/arcade/poker/engine";
import { drawOffer } from "@/lib/arcade/poker/perks";
import { rng } from "@/lib/arcade/rng";
import type { Genre } from "@/lib/arcade/server";
import type { Rarity } from "@/lib/game/types";

let n = 1;
const c = (seriesId: number, rarity: Rarity = "rare", genre: Genre = "battle", pow = 50): PkCard => ({
  id: n++, name: `c${n}`, rarity, imageUrl: null, series: `S${seriesId}`, seriesId, genre, pow,
});

describe("evaluate", () => {
  it.each([
    ["five of a series", [c(1), c(1), c(1), c(1), c(1)]],
    ["four of a kind", [c(1), c(1), c(1), c(1), c(2, "rare", "romance")]],
    ["full house", [c(1), c(1), c(1), c(2, "rare", "romance"), c(2, "rare", "romance")]],
    ["three of a kind", [c(1), c(1), c(1, "rare", "battle")]],
    ["two pairs", [c(1), c(1), c(2, "rare", "romance"), c(2, "rare", "romance")]],
    ["pair", [c(1), c(1, "rare", "battle")]],
    ["flush", [c(1), c(2), c(3), c(4), c(5)]],
    ["high card", [c(1, "rare", "romance"), c(2, "rare", "thrills")]],
  ] as const)("finds a %s", (hand, cards) => {
    expect(evaluate([...cards]).hand).toBe(hand.replace(/ /g, "_"));
  });

  it("scores the combo points plus the scoring cards power ÷ 10 × mult", () => {
    // pair: two cards of power 50 → points + 10 × mult; the kicker doesn't count
    const pairBonus = Math.round(10 * HANDS.pair.mult);
    const r = evaluate([c(1, "rare", "battle", 50), c(1, "rare", "battle", 50), c(9, "epic", "romance", 99)]);
    expect(r).toMatchObject({ hand: "pair", points: HANDS.pair.points, bonus: pairBonus, score: HANDS.pair.points + pairBonus });
    expect(r.scoring).toHaveLength(2);
    // high card takes the strongest card
    expect(evaluate([c(1, "rare", "romance", 40), c(2, "rare", "thrills", 90)])).toMatchObject({ hand: "high_card", score: HANDS.high_card.points + Math.round(9 * HANDS.high_card.mult) });
  });
});

const deckOf = () => Array.from({ length: 40 }, (_, i) => c(Math.floor(i / 5) + 1, "common", (["battle", "romance", "thrills", "fantasy"] as Genre[])[Math.floor(i / 5) % 4]));
const fixed = deckOf();
const base = () => fixed;
const ids = (cards: PkCard[]) => cards.map((x) => x.id);
const cleared = (target = 1) => play({ ...startPoker(base(), 7), target }, [0]);

describe("a game", () => {
  it("starts round 1 with 8 cards, 4 plays, 3 swaps and target TUNE.targets[0]", () => {
    const s = startPoker(base(), 7);
    expect(s.hand).toHaveLength(TUNE.handSize);
    expect(s).toMatchObject({ v: 2, round: 1, handsLeft: TUNE.plays, discardsLeft: TUNE.swaps, target: TUNE.targets[0], roundScore: 0, score: 0, over: false, offer: null });
  });

  it("the same seed deals the same hands; a different round reshuffles", () => {
    const a = startPoker(base(), 7);
    expect(ids(startPoker(base(), 7).hand)).toEqual(ids(a.hand));
    const r2 = pickPerk(cleared(), 0);
    expect(r2.round).toBe(2);
    expect(ids(r2.hand)).not.toEqual(ids(a.hand));
  });

  it("clearing the target adds leftover plays × TUNE.leftoverPerPlay and offers 3 distinct perks", () => {
    const s = cleared();
    expect(s.cleared).toBe(1);
    expect(s.score).toBe(s.played[0].score + (TUNE.plays - 1) * TUNE.leftoverPerPlay);
    expect(s.offer).toHaveLength(3);
    expect(new Set(s.offer!.map((p) => p.id)).size).toBe(3);
    expect(s.over).toBe(false);
  });

  it("play and discard are refused while an offer is open", () => {
    const s = cleared();
    expect(() => play(s, [0])).toThrow("invalid_action");
    expect(() => discard(s, [0])).toThrow("invalid_action");
  });

  it("pickPerk refuses a bad index or no offer", () => {
    expect(() => pickPerk(startPoker(base(), 7), 0)).toThrow("invalid_action");
    const s = cleared();
    expect(() => pickPerk(s, 3)).toThrow("invalid_action");
    expect(() => pickPerk(s, -1)).toThrow("invalid_action");
    expect(() => pickPerk(s, 0.5)).toThrow("invalid_action");
  });

  it("pickPerk starts round 2 with the perk applied", () => {
    const s = cleared();
    const extra = pickPerk({ ...s, offer: [{ id: "extra_play" }, { id: "big_hand" }, { id: "extra_swaps" }] }, 0);
    expect(extra).toMatchObject({ round: 2, handsLeft: TUNE.plays + 1, target: TUNE.targets[1], roundScore: 0, offer: null, perks: [{ id: "extra_play" }] });
    const big = pickPerk({ ...s, offer: [{ id: "big_hand" }, { id: "extra_play" }, { id: "extra_swaps" }] }, 0);
    expect(big.hand).toHaveLength(TUNE.handSize + 1);
    const swaps = pickPerk({ ...s, offer: [{ id: "extra_swaps" }, { id: "extra_play" }, { id: "big_hand" }] }, 0);
    expect(swaps.discardsLeft).toBe(TUNE.swaps + 2);
  });

  it("missing the target with no plays left ends the game, no offer", () => {
    let s: PkState = { ...startPoker(base(), 7), target: 1e9 };
    for (let i = 0; i < TUNE.plays; i++) s = play(s, [0]);
    expect(s.over).toBe(true);
    expect(s.offer).toBeNull();
    expect(s.cleared).toBe(0);
  });

  it("clearing round 3 ends the game with no offer", () => {
    const s = play({ ...startPoker(base(), 7), round: 3, target: 1 }, [0]);
    expect(s).toMatchObject({ over: true, offer: null, cleared: 1 });
  });

  it("an empty pile and empty hand end the game", () => {
    let s: PkState = { ...startPoker(fixed.slice(0, 10), 7), target: 1e9 };
    s = discard(s, [0, 1, 2, 3, 4]);
    expect(s.hand.length).toBeLessThan(TUNE.handSize);
    s = { ...s, handsLeft: 10 };
    while (!s.over) s = play(s, s.hand.slice(0, 5).map((_, i) => i));
    expect(s.hand).toHaveLength(0);
  });

  it("discarding the whole hand with a dry pile ends the game, no offer", () => {
    let s: PkState = { ...startPoker(fixed.slice(0, 10), 7), target: 1e9 };
    s = discard(s, [0, 1, 2, 3, 4]);
    s = discard(s, s.hand.map((_, i) => i));
    expect(s).toMatchObject({ over: true, offer: null });
    expect(s.hand).toHaveLength(0);
  });

  it("daily offers are the same for the same seed", () => {
    expect(cleared().offer).toEqual(cleared().offer);
  });

  it("offers a genre boost only for a genre in the deck, never a taken perk", () => {
    for (let seed = 0; seed < 30; seed++) {
      const o = drawOffer(base(), [{ id: "extra_play" }], rng(seed));
      expect(o.map((p) => p.id)).not.toContain("extra_play");
      for (const p of o) if (p.id === "genre_boost") expect(["battle", "romance", "thrills", "fantasy"]).toContain(p.genre);
    }
  });

  it.each([[[]], [[0, 1, 2, 3, 4, 5]], [[0, 0]], [[8]], [[-1]], [[1.5]]])("refuses the selection %j", (idx) => {
    const s = startPoker(base(), 7);
    expect(() => play(s, idx as number[])).toThrow("invalid_action");
    expect(() => discard(s, idx as number[])).toThrow("invalid_action");
  });

  it("discards up to TUNE.swaps times", () => {
    let s = startPoker(base(), 7);
    for (let i = 0; i < TUNE.swaps; i++) s = discard(s, [0, 1, 2, 3, 4]);
    expect(s.discardsLeft).toBe(0);
    expect(() => discard(s, [0])).toThrow("invalid_action");
  });

  it("suggests the best hands it can see", () => {
    const hand = [c(1), c(1), c(1), c(2, "rare", "romance"), c(2, "rare", "romance")];
    const best = bestHands(hand, []);
    expect(best[0].hand).toBe("full_house");
    expect(best[0].idx).toHaveLength(5);
  });
});

describe("perks in evaluate", () => {
  it("applies pairs_x2, genre_boost and rare_bonus", () => {
    const pair = () => [c(1, "rare", "battle", 50), c(1, "rare", "battle", 50)];
    const { points, mult } = HANDS.pair;
    const plain = points + Math.round(10 * mult);
    expect(evaluate(pair()).score).toBe(plain);
    expect(evaluate(pair(), [{ id: "pairs_x2" }]).score).toBe(points * 2 + Math.round(10 * mult));
    expect(evaluate(pair(), [{ id: "rare_bonus" }]).score).toBe(points + Math.round(20 * mult));
    expect(evaluate(pair(), [{ id: "genre_boost", genre: "battle" }]).score).toBe(Math.round(plain * 1.5));
    expect(evaluate(pair(), [{ id: "genre_boost", genre: "romance" }]).score).toBe(plain);
    // common cards get no rare bonus
    expect(evaluate([c(1, "common", "battle", 50), c(1, "common", "battle", 50)], [{ id: "rare_bonus" }]).score).toBe(plain);
  });
});

describe("run size", () => {
  it("stores neither the pile nor full played cards, and a run saved with a pile still plays the same", () => {
    const s = startPoker(base(), 7);
    expect(Object.keys(s)).not.toContain("pile");
    const p = play(s, [0, 1]);
    expect(p.played[0].cardIds).toEqual([s.hand[0].id, s.hand[1].id]);
    const saved = JSON.parse(JSON.stringify({ ...s, pile: [] }));
    expect(play(saved, [0, 1]).hand).toEqual(p.hand);
  });
});

describe("pokerView", () => {
  it("hides seed, base and pile", () => {
    const view = pokerView(startPoker(base(), 7));
    for (const k of ["seed", "base", "pile"]) expect(Object.keys(view)).not.toContain(k);
    expect(view).toMatchObject({ v: 2, rounds: 3, deckLeft: 32 });
  });

  it("reads an old state", () => {
    const old = { deck: base(), next: 8, hand: base().slice(0, 8), handsLeft: 3, discardsLeft: 2, score: 40, played: [{ hand: "pair" as const, score: 40, cards: [] }], over: false };
    expect(pokerView(old)).toMatchObject({ round: 1, rounds: 3, target: 0, roundScore: 40, perks: [], offer: null, cleared: 0, deckLeft: 32, played: [{ round: 1, hand: "pair", score: 40 }] });
  });
});

describe("no rarity runs", () => {
  it("five rarities in a row, mixed series and genres, is only a high card", () => {
    const cards = [c(1, "common", "romance"), c(2, "uncommon", "thrills"), c(3, "rare", "fantasy"), c(4, "epic", "battle"), c(5, "legendary", "romance")];
    expect(evaluate(cards).hand).toBe("high_card");
  });
});
