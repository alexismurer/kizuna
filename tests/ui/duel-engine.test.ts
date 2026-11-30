import { describe, expect, it } from "vitest";
import type { CardData } from "@/components/card/CardView";
import { chooseAction, chooseHard } from "@/lib/duel/ai";
import { abilityOf, strengthOf, toUnit, type DeckCard, type UnitCard } from "@/lib/duel/cards";
import { autoList, toDeck } from "@/lib/duel/deck";
import { apply, burnPreview, createGame, decoyTargets, strengthParts, legalActions, score, unitStrength, type GameState, type Side } from "@/lib/duel/engine";
import { viewFor } from "@/lib/duel/view";
import type { Rarity } from "@/lib/game/types";

const card = (n: number, over: Partial<CardData> = {}): CardData => ({
  id: n,
  number: n,
  name: `C${n}`,
  nativeName: null,
  imageUrl: null,
  seriesId: n,
  seriesTitle: `S${n}`,
  rarity: "common" as Rarity,
  pow: 70,
  aura: 50,
  ...over,
});

const unit = (n: number, over: Partial<Omit<UnitCard, "uid">> = {}): DeckCard => ({
  ...toUnit(card(n)),
  ability: null,
  hero: false,
  row: 0,
  base: 5,
  ...over,
});

const filler = (from: number, count: number) => Array.from({ length: count }, (_, i) => unit(from + i, { base: 1 }));

// a started game where both players are past the redraw and side 0 moves first
function started(a: DeckCard[], b: DeckCard[]): GameState {
  let s = createGame({ decks: [a, b], names: ["A", "B"], seed: 1 });
  // every listed card in hand, in the listed order (the deck was shuffled)
  for (const p of s.players) {
    p.hand = [...p.hand, ...p.deck].sort((x, y) => uidIndex(x.uid) - uidIndex(y.uid));
    p.deck = [];
  }
  s = apply(s, 0, { type: "ready" });
  s = apply(s, 1, { type: "ready" });
  s.turn = 0;
  return s;
}
const uidIndex = (uid: string) => Number(uid.slice(1));
const uid = (side: Side, i: number) => `${side === 0 ? "a" : "b"}${i}`;

describe("card stats", () => {
  it("turns POW into strength 1–10", () => {
    expect(strengthOf(41)).toBe(1);
    expect(strengthOf(70)).toBe(5);
    expect(strengthOf(99)).toBe(10);
  });

  it("gives commons no ability and epics always one", () => {
    for (let n = 1; n < 200; n++) {
      expect(abilityOf(n, "common")).toBeNull();
      expect(abilityOf(n, "epic")).not.toBeNull();
    }
  });

  it("makes mythics heroes with full strength", () => {
    const u = toUnit(card(1, { pow: 99, rarity: "mythic" }));
    expect(u.hero).toBe(true);
    expect(u.base).toBe(10);
  });
});

describe("engine", () => {
  it("deals 10 cards each and allows 2 redraws", () => {
    let s = createGame({ decks: [filler(1, 25), filler(100, 25)], names: ["A", "B"], seed: 7 });
    expect(s.players[0].hand).toHaveLength(10);
    expect(s.players[0].deck).toHaveLength(15);
    const first = s.players[0].hand[0].uid;
    s = apply(s, 0, { type: "redraw", uid: first });
    expect(s.players[0].hand.some((c) => c.uid === first)).toBe(false);
    expect(s.players[0].hand).toHaveLength(10);
    s = apply(s, 0, { type: "redraw", uid: s.players[0].hand[0].uid });
    expect(s.players[0].ready).toBe(true);
    expect(s.phase).toBe("redraw");
    s = apply(s, 1, { type: "ready" });
    expect(s.phase).toBe("play");
  });

  it("rejects moves out of turn", () => {
    const s = started([unit(1)], [unit(2)]);
    expect(() => apply(s, 1, { type: "pass" })).toThrow("notYourTurn");
  });

  it("plays a round to the end and takes a life from the loser", () => {
    let s = started([unit(1, { base: 7 }), unit(2)], [unit(3, { base: 3 }), unit(4)]);
    s = apply(s, 0, { type: "play", uid: uid(0, 0) });
    expect(s.turn).toBe(1);
    s = apply(s, 1, { type: "play", uid: uid(1, 0) });
    s = apply(s, 0, { type: "pass" });
    s = apply(s, 1, { type: "pass" });
    expect(s.rounds[0]).toEqual({ scores: [7, 3], winner: 0 });
    expect(s.players[1].lives).toBe(1);
    expect(s.round).toBe(2);
    expect(s.turn).toBe(1); // the loser starts
    expect(s.players[0].discard).toHaveLength(1);
  });

  it("lets the other player keep playing after one passes", () => {
    let s = started([unit(1), unit(2)], [unit(3), unit(4), unit(5)]);
    s = apply(s, 0, { type: "pass" });
    s = apply(s, 1, { type: "play", uid: uid(1, 0) });
    expect(s.turn).toBe(1);
  });

  it("ends the match after two lost rounds", () => {
    let s = started([unit(1, { base: 9 }), unit(2, { base: 9 })], [unit(3, { base: 1 }), unit(4, { base: 1 })]);
    for (let round = 0; round < 2; round++) {
      s = apply(s, s.turn, { type: "pass" });
      if (s.phase !== "over") s = apply(s, s.turn, { type: "pass" });
    }
    expect(s.phase).toBe("over");
    expect(s.winner).toBeNull(); // both empty boards: two draws
  });

  it("applies weather, bond, morale and horn in order; heroes ignore them", () => {
    let s = started(
      [
        unit(1, { base: 6, seriesId: 9 }),
        unit(2, { base: 4, seriesId: 9, ability: "morale" }),
        unit(3, { base: 8, hero: true }),
        { kind: "tactic", tactic: "horn" },
        { kind: "tactic", tactic: "frost" },
      ],
      filler(100, 6),
    );
    const play = (u: string, row?: 0 | 1 | 2) => {
      s = apply(s, 0, { type: "play", uid: u, row });
      if (s.turn === 1) s = apply(s, 1, { type: "play", uid: s.players[1].hand[0].uid });
    };
    play(uid(0, 0));
    play(uid(0, 1));
    // 6 +1 bond +1 morale = 8, 4 +1 bond = 5
    expect(score(s, 0)).toBe(13);
    play(uid(0, 2));
    expect(score(s, 0)).toBe(21);
    play(uid(0, 3), 0);
    expect(score(s, 0)).toBe(26 + 8);
    play(uid(0, 4));
    // frost: 1+1+1 = 3 → ×2 = 6, 1+1 = 2 → ×2 = 4, hero 8
    const [a, b, hero] = s.players[0].rows[0];
    expect(unitStrength(s, 0, 0, a)).toBe(6);
    expect(unitStrength(s, 0, 0, b)).toBe(4);
    expect(unitStrength(s, 0, 0, hero)).toBe(8);
  });

  it("sends a spy to the opponent's side and draws two", () => {
    const a = [unit(1, { base: 2, ability: "spy" }), ...filler(10, 12)];
    let s = createGame({ decks: [a, filler(100, 20)], names: ["A", "B"], seed: 3 });
    // make sure the spy is in hand
    const spy = s.players[0].hand.find((c) => c.uid === "a0") ?? s.players[0].deck.find((c) => c.uid === "a0")!;
    s.players[0].deck = s.players[0].deck.filter((c) => c !== spy);
    s.players[0].hand = [spy, ...s.players[0].hand.filter((c) => c !== spy)].slice(0, 10);
    s = apply(apply(s, 0, { type: "ready" }), 1, { type: "ready" });
    s.turn = 0;
    const before = s.players[0].hand.length;
    s = apply(s, 0, { type: "play", uid: "a0" });
    expect(s.players[1].rows[0].map((u) => u.uid)).toEqual(["a0"]);
    expect(s.players[0].hand).toHaveLength(before - 1 + 2);
  });

  it("burn destroys only the opponent's strongest non-hero units", () => {
    let s = started(
      [unit(1, { base: 9 }), { kind: "tactic", tactic: "burn" }, unit(5, { base: 10, hero: true })],
      [unit(2, { base: 9 }), unit(3, { base: 2 }), unit(4)],
    );
    s = apply(s, 0, { type: "play", uid: uid(0, 0) });
    s = apply(s, 1, { type: "play", uid: uid(1, 0) });
    s = apply(s, 0, { type: "play", uid: uid(0, 2) });
    s = apply(s, 1, { type: "play", uid: uid(1, 1) });
    // the preview names what will burn before the card is played
    expect(burnPreview(s, 0, s.players[0].hand.find((c) => c.uid === uid(0, 1))!).map((u) => u.name)).toEqual(["C2"]);
    s = apply(s, 0, { type: "play", uid: uid(0, 1) });
    // A's own 9 survives even though it ties the burned card
    expect(s.players[0].rows[0].map((u) => u.name)).toEqual(["C1", "C5"]);
    expect(s.players[1].rows[0].map((u) => u.name)).toEqual(["C3"]);
    expect(s.players[1].discard).toHaveLength(1);
    expect(s.log.at(-1)).toEqual({ kind: "destroy", side: 0, cards: ["C2"] });
  });

  it("a burn with nothing to hit still says so in the log", () => {
    let s = started([{ kind: "tactic", tactic: "burn" }, unit(1)], [unit(2, { hero: true }), unit(3)]);
    s = apply(s, 0, { type: "play", uid: uid(0, 1) });
    s = apply(s, 1, { type: "play", uid: uid(1, 0) });
    s = apply(s, 0, { type: "play", uid: uid(0, 0) });
    expect(s.players[1].rows[0].map((u) => u.name)).toEqual(["C2"]);
    expect(s.log.at(-1)).toEqual({ kind: "destroy", side: 0, cards: [] });
  });

  it("muster pulls same-series cards from the deck; medic revives the card you pick", () => {
    let s = createGame({
      decks: [
        [unit(1, { seriesId: 7, ability: "muster" }), unit(2, { seriesId: 7, row: 1 }), ...filler(10, 20)],
        filler(100, 20),
      ],
      names: ["A", "B"],
      seed: 5,
    });
    const p = s.players[0];
    const all = [...p.hand, ...p.deck];
    const pick = (id: string) => all.find((c) => c.uid === id)!;
    p.hand = [pick("a0"), ...all.filter((c) => c.uid !== "a0" && c.uid !== "a1").slice(0, 9)];
    p.deck = [pick("a1"), ...all.filter((c) => !p.hand.includes(c) && c.uid !== "a1")];
    s = apply(apply(s, 0, { type: "ready" }), 1, { type: "ready" });
    s.turn = 0;
    s = apply(s, 0, { type: "play", uid: "a0" });
    expect(s.players[0].rows[1].map((u) => u.uid)).toEqual(["a1"]);

    // gather leaves kin in the hand alone, brings at most 2 from the deck (no spies), and logs how many came
    let g = started(
      [unit(1, { seriesId: 9, ability: "muster" }), unit(2, { seriesId: 9, row: 2 }), unit(3, { seriesId: 9, ability: "spy" }), unit(4)],
      filler(100, 4),
    );
    const kin = [5, 6, 7].map((n, i) => toUnitCard(unit(n, { seriesId: 9, row: 1 }), `a${20 + i}`));
    g.players[0].deck = [kin[0], toUnitCard(unit(8), "a30"), kin[1], kin[2]];
    g = apply(g, 0, { type: "play", uid: uid(0, 0) });
    expect(g.players[0].rows[1].map((u) => u.uid)).toEqual(["a20", "a21"]);
    expect(g.players[0].rows[2]).toHaveLength(0);
    expect(g.players[0].hand.map((c) => c.uid)).toEqual([uid(0, 1), uid(0, 2), uid(0, 3)]);
    expect(g.players[0].deck.map((c) => c.uid)).toEqual(["a30", "a22"]);
    expect(g.log.find((e) => e.kind === "muster")).toMatchObject({ count: 2 });

    // medic: you pick who comes back, and must pick when someone can
    let m = started([unit(1, { ability: "medic", base: 2 }), unit(2)], filler(100, 4));
    m.players[0].discard = [toUnitCard(unit(50, { base: 3 }), "a50"), toUnitCard(unit(51, { base: 8 }), "a51"), toUnitCard(unit(52, { hero: true }), "a52")];
    m = apply(m, 0, { type: "play", uid: uid(0, 0) });
    // the turn waits for the pick: nothing else is allowed, heroes can't be picked
    expect(m.turn).toBe(0);
    expect(m.revives).toHaveLength(1);
    expect(legalActions(m, 0)).toEqual([{ type: "revive", target: "a50" }, { type: "revive", target: "a51" }]);
    expect(() => apply(m, 0, { type: "pass" })).toThrow("pickRevive");
    expect(() => apply(m, 0, { type: "revive", target: "a52" })).toThrow("pickTarget");
    m = apply(m, 0, { type: "revive", target: "a50" });
    expect(m.players[0].rows[0].map((u) => u.uid)).toEqual([uid(0, 0), "a50"]);
    expect(m.players[0].discard.map((u) => u.uid)).toEqual(["a51", "a52"]);
    expect(m.revives).toEqual([]);
    expect(m.log.find((e) => e.kind === "revive")).toMatchObject({ card: "C50", by: "C1" });
    expect(m.turn).toBe(1);

    // with nobody to revive, a healer plays like any card
    let e = started([unit(1, { ability: "medic" })], filler(100, 2));
    e = apply(e, 0, { type: "play", uid: uid(0, 0) });
    expect(e.players[0].rows[0]).toHaveLength(1);
  });

  it("a gathered gatherer calls 2 more, a gathered spy crosses over and draws, a revived healer picks again", () => {
    let s = started([unit(1, { seriesId: 9, ability: "muster" }), unit(2)], filler(100, 4));
    const k = (n: number, over: Partial<UnitCard>, id: string) => toUnitCard(unit(n, { seriesId: 9, ...over }), id);
    s.players[0].deck = [
      k(10, { ability: "muster", row: 1 }, "a10"),
      k(11, { ability: "spy", row: 2 }, "a11"),
      k(12, { row: 1 }, "a12"),
      k(13, { row: 1 }, "a13"),
      toUnitCard(unit(14), "a14"),
      toUnitCard(unit(15), "a15"),
    ];
    s = apply(s, 0, { type: "play", uid: uid(0, 0) });
    // a0 gathers a10 + a11; a10 gathers a12 + a13; the spy a11 lands on their side and we draw 2
    expect(s.players[0].rows[1].map((u) => u.uid)).toEqual(["a10", "a12", "a13"]);
    expect(s.players[1].rows[2].map((u) => u.uid)).toEqual(["a11"]);
    expect(s.players[0].hand.map((c) => c.uid)).toEqual([uid(0, 1), "a14", "a15"]);
    expect(s.log.filter((e) => e.kind === "muster").map((e) => e.kind === "muster" && e.cards)).toEqual([["C10", "C11"], ["C12", "C13"]]);

    // a healer that brings back a healer: you pick twice
    let m = started([unit(1, { ability: "medic" }), unit(2)], filler(100, 4));
    m.players[0].discard = [toUnitCard(unit(50, { ability: "medic" }), "a50"), toUnitCard(unit(51), "a51")];
    m = apply(m, 0, { type: "play", uid: uid(0, 0) });
    m = apply(m, 0, { type: "revive", target: "a50" });
    expect(m.revives).toHaveLength(1);
    expect(m.turn).toBe(0);
    m = apply(m, 0, { type: "revive", target: "a51" });
    expect(m.players[0].rows[0].map((u) => u.uid)).toEqual([uid(0, 0), "a50", "a51"]);
    expect(m.turn).toBe(1);
  });

  it("a fallen spy goes to the discard of the side it stood on", () => {
    let s = started([unit(1, { ability: "spy" }), unit(2)], [unit(10, { ability: "medic" }), ...filler(100, 3)]);
    s = apply(s, 0, { type: "play", uid: uid(0, 0) });
    s = apply(s, 1, { type: "pass" });
    s = apply(s, 0, { type: "pass" });
    expect(s.players[0].discard).toHaveLength(0);
    expect(s.players[1].discard.map((u) => u.uid)).toEqual([uid(0, 0)]);
    // so their healer can bring it back (and it crosses back to our side as their spy)
    s.turn = 1;
    s = apply(s, 1, { type: "play", uid: uid(1, 0) });
    s = apply(s, 1, { type: "revive", target: uid(0, 0) });
    expect(s.players[0].rows[0].map((u) => u.uid)).toEqual([uid(0, 0)]);
  });

  it("explains a unit's strength", () => {
    const s = started([unit(1, { seriesId: 3, base: 6 }), unit(2, { seriesId: 3, base: 6, ability: "morale" })], filler(100, 2));
    s.players[0].rows[0] = s.players[0].hand.splice(0, 2) as UnitCard[];
    expect(strengthParts(s, 0, 0, s.players[0].rows[0][0])).toEqual({ base: 6, weather: false, bond: 1, cheer: 1, horn: false, total: 8 });
    expect(strengthParts(s, 0, 0, s.players[0].rows[0][1])).toMatchObject({ bond: 1, cheer: 0, total: 7 });
  });

  it("caps the Kizuna bond at +3", () => {
    const s = started(Array.from({ length: 6 }, (_, i) => unit(i + 1, { seriesId: 4, base: 2 })), filler(100, 2));
    s.players[0].rows[0] = s.players[0].hand.splice(0, 6) as UnitCard[];
    // 5 kin on the board, but the bond stops at +3
    expect(unitStrength(s, 0, 0, s.players[0].rows[0][0])).toBe(5);
  });

  it("a decoy takes one of your units (or an enemy spy) back into your hand and stays in its place", () => {
    let s = started([unit(1, { base: 4 }), { kind: "tactic", tactic: "decoy" }, unit(3)], [unit(10, { ability: "spy", base: 6 }), ...filler(100, 3)]);
    // nothing on your side yet: the decoy can't be played
    expect(legalActions(s, 0).some((a) => a.type === "play" && a.uid === uid(0, 1))).toBe(false);
    expect(() => apply(s, 0, { type: "play", uid: uid(0, 1) })).toThrow("noDecoyTarget");
    s = apply(s, 0, { type: "play", uid: uid(0, 0) });
    s = apply(s, 1, { type: "play", uid: uid(1, 0) }); // their spy lands on our side
    expect(s.players[0].rows[0].map((u) => u.uid)).toEqual([uid(0, 0), uid(1, 0)]);
    expect(() => apply(s, 0, { type: "play", uid: uid(0, 1) })).toThrow("pickTarget");
    s = apply(s, 0, { type: "play", uid: uid(0, 1), target: uid(1, 0) });
    expect(s.players[0].rows[0].map((u) => u.uid)).toEqual([uid(0, 0), uid(0, 1)]);
    const decoy = s.players[0].rows[0][1];
    expect(decoy).toMatchObject({ decoy: true, base: 0 });
    expect(unitStrength(s, 0, 0, decoy)).toBe(0);
    expect(score(s, 0)).toBe(4);
    expect(s.players[0].hand.map((c) => c.uid)).toEqual([uid(0, 2), uid(1, 0)]);
    expect(s.log.at(-1)).toMatchObject({ kind: "decoy", side: 0 });
    // and the spy now works for us: it goes to their side and we draw
    s = apply(s, 1, { type: "pass" });
    s.players[0].deck = [toUnitCard(unit(60), "a60")];
    s = apply(s, 0, { type: "play", uid: uid(1, 0) });
    expect(s.players[1].rows[0].map((u) => u.uid)).toEqual([uid(1, 0)]);
    expect(s.players[0].hand.map((c) => c.uid)).toContain("a60");
  });

  it("a decoy on the board stays at 0, can't be burned, revived or decoyed, and leaves with the round", () => {
    let s = started(
      [unit(1, { base: 4 }), { kind: "tactic", tactic: "decoy" }, unit(3, { ability: "morale" }), { kind: "tactic", tactic: "frost" }, { kind: "tactic", tactic: "decoy" }],
      [{ kind: "tactic", tactic: "burn" }, ...filler(100, 4)],
    );
    s = apply(s, 0, { type: "play", uid: uid(0, 0) });
    s = apply(s, 1, { type: "play", uid: uid(1, 1) });
    s = apply(s, 0, { type: "play", uid: uid(0, 1), target: uid(0, 0) });
    s = apply(s, 1, { type: "play", uid: uid(1, 2) });
    s = apply(s, 0, { type: "play", uid: uid(0, 2) }); // Cheer next to the decoy
    s = apply(s, 1, { type: "play", uid: uid(1, 3) });
    s = apply(s, 0, { type: "play", uid: uid(0, 3) }); // Blizzard on the front row
    const decoy = s.players[0].rows[0].find((u) => u.decoy)!;
    expect(unitStrength(s, 0, 0, decoy)).toBe(0);
    // the second decoy may take the Cheer unit back, not the first decoy
    expect(decoyTargets(s, 0).map((u) => u.uid)).toEqual([uid(0, 2)]);
    // their burn hits the Cheer unit, never the decoy
    s = apply(s, 1, { type: "play", uid: uid(1, 0) });
    expect(s.players[0].rows[0].map((u) => u.uid)).toEqual([uid(0, 1)]);
    s = apply(s, 0, { type: "pass" });
    s = apply(s, 1, { type: "pass" });
    expect(s.players[0].rows[0]).toHaveLength(0);
    expect(s.players[0].discard.map((u) => u.uid)).toEqual([uid(0, 2)]);
  });

  it("cards brought by gather use their own ability (a healer revives)", () => {
    let s = started(
      [unit(1, { seriesId: 9, ability: "muster" }), unit(2, { seriesId: 9, ability: "medic", row: 1 }), unit(3)],
      filler(100, 4),
    );
    s.players[0].discard = [toUnitCard(unit(50, { base: 8 }), "a50")];
    // the healer waits in the deck (gather only calls from there); you pick for it too
    s.players[0].deck = s.players[0].hand.splice(1, 1);
    s = apply(s, 0, { type: "play", uid: uid(0, 0) });
    expect(s.players[0].rows[1].map((u) => u.uid)).toEqual([uid(0, 1)]);
    expect(s.revives).toHaveLength(1);
    s = apply(s, 0, { type: "revive", target: "a50" });
    expect(s.players[0].rows[0].map((u) => u.uid)).toEqual([uid(0, 0), "a50"]);
    expect(s.players[0].discard).toHaveLength(0);
    expect(s.log.some((e) => e.kind === "revive")).toBe(true);
  });

  it("offers a horn on each free row", () => {
    const s = started([{ kind: "tactic", tactic: "horn" }], filler(100, 2));
    expect(legalActions(s, 0).filter((a) => a.type === "play")).toHaveLength(3);
  });
});

const toUnitCard = (c: DeckCard, id: string) => ({ ...c, uid: id }) as UnitCard;

describe("view", () => {
  it("hides the opponent's hand and both decks", () => {
    const s = createGame({ decks: [filler(1, 25), filler(100, 25)], names: ["A", "B"], seed: 2 });
    const v = viewFor(s, 0);
    expect(v.players[0].hand.every((c) => c.kind === "unit")).toBe(true);
    expect(v.players[1].hand.every((c) => c.kind === "hidden")).toBe(true);
    expect(v.players[0].deck.every((c) => c.kind === "hidden")).toBe(true);
    expect(v.players[1].hand).toHaveLength(10);
    expect(v.seed).toBe(0);
  });
});

describe("ai", () => {
  it("finishes whole matches against itself without errors", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const mk = (from: number) => {
        const owned = Array.from({ length: 40 }, (_, i) => card(from + i, { pow: 45 + ((i * 7) % 55), rarity: (["common", "uncommon", "rare", "epic", "legendary", "mythic"] as Rarity[])[i % 6], seriesId: (from + i) % 5 }));
        return toDeck(autoList(owned), new Map(owned.map((c) => [c.id, c])));
      };
      let s = createGame({ decks: [mk(1), mk(500)], names: ["A", "B"], seed });
      let guard = 0;
      while (s.phase !== "over" && guard++ < 500) {
        if (s.phase === "redraw") {
          s = apply(s, 0, chooseAction(s, 0));
          s = apply(s, 1, chooseAction(s, 1));
        } else s = apply(s, s.turn, chooseAction(s, s.turn));
      }
      expect(s.phase).toBe("over");
    }
  });

  it("passes when ahead and the opponent has passed", () => {
    let s = started([unit(1, { base: 9 }), unit(2)], [unit(3, { base: 1 }), unit(4)]);
    s = apply(s, 0, { type: "play", uid: uid(0, 0) });
    s = apply(s, 1, { type: "pass" });
    // side 0 to move again (side 1 passed)
    expect(chooseAction(s, 0)).toEqual({ type: "pass" });
  });

  // a seeded random so the playouts are repeatable
  const seeded = (n: number) => () => ((n = (n * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

  it("hard picks a legal move", () => {
    const s = started([unit(1, { base: 9 }), unit(2), unit(3, { base: 2 })], [unit(4, { base: 3 }), unit(5), unit(6, { base: 8 })]);
    const move = chooseHard(s, 0, { playouts: 60, rand: seeded(7) });
    expect(legalActions(s, 0)).toContainEqual(move);
  });

  it("hard does not peek at the opponent's hand", () => {
    const s = started([unit(1, { base: 9 }), unit(2), unit(3, { base: 2 })], [unit(4, { base: 3 }), unit(5), unit(6, { base: 8 })]);
    // same cards, other order: whatever it guesses can't depend on the real deal
    const swapped = structuredClone(s);
    const p = swapped.players[1];
    p.hand.reverse();
    expect(chooseHard(swapped, 0, { playouts: 60, rand: seeded(7) })).toEqual(chooseHard(s, 0, { playouts: 60, rand: seeded(7) }));
  });

  it("hard takes a won round when the opponent has passed", () => {
    let s = started([unit(1, { base: 2 }), unit(2, { base: 6 }), unit(3)], [unit(4, { base: 5 }), unit(5)]);
    s = apply(s, 0, { type: "play", uid: uid(0, 0) });
    s = apply(s, 1, { type: "play", uid: uid(1, 0) });
    s = apply(s, 0, { type: "play", uid: uid(0, 2) });
    s = apply(s, 1, { type: "pass" });
    // 7 vs 5: ahead already, so passing wins the round and keeps a card
    expect(chooseHard(s, 0, { playouts: 200, rand: seeded(3) })).toEqual({ type: "pass" });
  });
});
