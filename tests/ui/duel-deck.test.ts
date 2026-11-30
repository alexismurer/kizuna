import { describe, expect, it } from "vitest";
import type { CardData } from "@/components/card/CardView";
import { abilityOf, toUnit } from "@/lib/duel/cards";
import { aiDeck, ONLY_SERIES, autoList, canAdd, canAddTactic, deckIssues, deckOk, sanitize, toDeck } from "@/lib/duel/deck";
import type { Rarity } from "@/lib/game/types";

const card = (n: number, rarity: Rarity, pow = 60): CardData => ({
  id: n, number: n, name: `C${n}`, nativeName: null, imageUrl: null, seriesId: n % 7, seriesTitle: "S", rarity, pow, aura: 50,
});
// a big collection: 5 mythics, 10 legendaries, 10 epics, 40 commons
const owned = [
  ...Array.from({ length: 5 }, (_, i) => card(i + 1, "mythic", 99)),
  ...Array.from({ length: 10 }, (_, i) => card(i + 10, "legendary", 95)),
  ...Array.from({ length: 10 }, (_, i) => card(i + 30, "epic", 88)),
  ...Array.from({ length: 40 }, (_, i) => card(i + 100, "common", 45)),
];
const byId = new Map(owned.map((c) => [c.id, c]));

describe("deck rules", () => {
  it("auto-fill keeps the rarity caps even with a big collection", () => {
    const list = autoList(owned);
    const units = list.cards.map((id) => byId.get(id)!);
    expect(units).toHaveLength(25);
    expect(units.filter((u) => u.rarity === "mythic")).toHaveLength(1);
    expect(units.filter((u) => u.rarity === "legendary")).toHaveLength(2);
    expect(units.filter((u) => u.rarity === "epic")).toHaveLength(4);
    expect(deckIssues(units, list.tactics)).toEqual([]);
    expect(deckOk(toDeck(list, byId))).toBe(true);
  });

  it("reports size, rarity and tactic problems", () => {
    const units = [card(1, "mythic"), card(2, "mythic"), card(3, "common")];
    expect(deckIssues(units, ["frost", "frost", "frost"])).toEqual([
      { kind: "tooFew", n: 3 },
      { kind: "rarity", rarity: "mythic", n: 2, max: 1 },
      { kind: "tacticCopies", tactic: "frost" },
    ]);
  });

  it("canAdd / canAddTactic follow the caps", () => {
    expect(canAdd([card(1, "legendary"), card(2, "legendary")], card(3, "legendary"))).toBe(false);
    expect(canAdd([card(1, "legendary")], card(3, "legendary"))).toBe(true);
    expect(canAdd(Array.from({ length: 25 }, (_, i) => card(i, "common")), card(99, "common"))).toBe(false);
    expect(canAddTactic(["burn", "burn"], "burn")).toBe(false);
    expect(canAddTactic(["frost", "fog", "storm", "clear", "horn", "burn"], "fog")).toBe(false);
  });

  it("allows at most 3 units with the same ability", () => {
    // uncommons/rares with a known ability, worked out from their number
    const healers = Array.from({ length: 400 }, (_, i) => card(i + 1000, "rare")).filter((c) => abilityOf(c.number, c.rarity) === "medic");
    expect(canAdd(healers.slice(0, 3), healers[3])).toBe(false);
    expect(canAdd(healers.slice(0, 2), healers[3])).toBe(true);
    const units = [...healers.slice(0, 4), ...Array.from({ length: 20 }, (_, i) => card(i + 100, "common"))];
    expect(deckIssues(units, [])).toEqual([{ kind: "ability", ability: "medic", n: 4, max: 3 }]);
    expect(deckOk(units.map(toUnit))).toBe(false);
  });

  it("auto-fill never puts 4 of one ability in a deck", () => {
    const many = Array.from({ length: 200 }, (_, i) => card(i + 2000, "rare", 90));
    const units = autoList([...many, ...owned]).cards.map((id) => [...many, ...owned].find((c) => c.id === id)!);
    expect(units).toHaveLength(25);
    expect(deckIssues(units, [])).toEqual([]);
  });

  it("rejects a wire deck over the caps or with a card twice", () => {
    const over = [...owned.slice(0, 5), ...owned.slice(25, 45)].map(toUnit);
    expect(deckOk(over)).toBe(false);
    const legal = toDeck(autoList(owned), byId);
    const dup = [...legal.slice(0, 24), legal[0], ...legal.slice(25)];
    expect(deckOk(dup)).toBe(false);
  });

  it("sanitize drops cards you no longer own and duplicates", () => {
    expect(sanitize({ cards: [1, 1, 9999], tactics: ["burn", "nope" as never] }, byId)).toEqual({ cards: [1], tactics: ["burn"] });
  });
});

describe("AI deck", () => {
  it("is legal, leans on its series and keeps the strongest cards", () => {
    const deck = aiDeck(owned, [3]);
    const units = deck.flatMap((c) => (c.kind === "unit" ? [c] : []));
    expect(deckOk(deck)).toBe(true);
    expect(units).toHaveLength(25);
    expect(units.filter((u) => u.rarity === "mythic")).toHaveLength(1);
    // its series' epics and legendaries make it in, but never a series common over a stronger card
    expect(units.filter((u) => u.seriesId === 3 && u.rarity !== "common").length).toBeGreaterThanOrEqual(4);
    const weakest = Math.min(...units.filter((u) => u.seriesId !== 3).map((u) => u.base));
    expect(units.filter((u) => u.seriesId === 3 && u.base < weakest - 2)).toEqual([]);
  });

  it("prefers a series rare over a slightly stronger rare from elsewhere", () => {
    const rares = [card(501, "rare", 80), card(507, "rare", 75)]; // 507 is series 3 (507 % 7)
    // plenty of rares between the two (series 5, 6, 0… never 3), so the deck fills before 501
    const fill = Array.from({ length: 80 }, (_, i) => card(600 + i * 7, "rare", 85));
    const units = aiDeck([...rares, ...fill], [3]).flatMap((c) => (c.kind === "unit" ? [c] : []));
    expect(units.map((u) => u.number)).toContain(507);
    expect(units.map((u) => u.number)).not.toContain(501);
  });
});

describe("AI deck, series only", () => {
  it("takes every card of its series it can before any other", () => {
    const deck = aiDeck(owned, [3], ONLY_SERIES);
    const units = deck.flatMap((c) => (c.kind === "unit" ? [c] : []));
    expect(deckOk(deck)).toBe(true);
    // series 3's commons get in ahead of stronger cards from elsewhere
    expect(units.filter((u) => u.seriesId === 3 && u.rarity === "common").length).toBeGreaterThanOrEqual(4);
  });
});
