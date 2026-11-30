import type { CardData } from "@/components/card/CardView";
import type { Rarity } from "@/lib/game/types";
import { ABILITY_MAX, abilityOf, DECK_SIZE, DEFAULT_TACTICS, MIN_DECK, TACTICS, toUnit, type Ability, type DeckCard, type Tactic } from "./cards";

// Deck rules: 22–25 units, at most 1 Mythic, 2 Legendary and 4 Epic, at most 3 units of one ability,
// up to 6 tactics (2 of a kind). The caps keep a big collection from turning into an unbeatable deck.
export const RARITY_CAP: Partial<Record<Rarity, number>> = { mythic: 1, legendary: 2, epic: 4 };
export const CAPPED: Rarity[] = ["mythic", "legendary", "epic"];
export const TACTIC_MAX = 6;
export const TACTIC_COPIES = 2;

// what a player saves: owned card ids plus the tactics they picked
export type DeckList = { cards: number[]; tactics: Tactic[] };

// a catalog card or a deck unit: either knows its ability (a catalog card works it out from its number)
type Capped = { rarity: Rarity; number: number; ability?: Ability | null };
const abilityFor = (u: Capped): Ability | null => (u.ability !== undefined ? u.ability : abilityOf(u.number, u.rarity));

export type DeckIssue =
  | { kind: "tooFew"; n: number }
  | { kind: "tooMany"; n: number }
  | { kind: "rarity"; rarity: Rarity; n: number; max: number }
  | { kind: "ability"; ability: Ability; n: number; max: number }
  | { kind: "tactics"; n: number }
  | { kind: "tacticCopies"; tactic: Tactic };

const countBy = <T, K extends string>(list: T[], key: (x: T) => K) => {
  const out = {} as Record<K, number>;
  for (const x of list) out[key(x)] = (out[key(x)] ?? 0) + 1;
  return out;
};

// how many units of each ability the deck holds
export function abilityCounts(units: Capped[]): Partial<Record<Ability, number>> {
  const out: Partial<Record<Ability, number>> = {};
  for (const u of units) {
    const a = abilityFor(u);
    if (a) out[a] = (out[a] ?? 0) + 1;
  }
  return out;
}

export function deckIssues(units: Capped[], tactics: Tactic[]): DeckIssue[] {
  const issues: DeckIssue[] = [];
  if (units.length < MIN_DECK) issues.push({ kind: "tooFew", n: units.length });
  if (units.length > DECK_SIZE) issues.push({ kind: "tooMany", n: units.length });
  const rarities = countBy(units, (u) => u.rarity);
  for (const r of CAPPED) {
    const max = RARITY_CAP[r]!;
    if ((rarities[r] ?? 0) > max) issues.push({ kind: "rarity", rarity: r, n: rarities[r], max });
  }
  for (const [a, n] of Object.entries(abilityCounts(units)) as [Ability, number][]) {
    if (n > ABILITY_MAX) issues.push({ kind: "ability", ability: a, n, max: ABILITY_MAX });
  }
  if (tactics.length > TACTIC_MAX) issues.push({ kind: "tactics", n: tactics.length });
  const kinds = countBy(tactics, (t) => t);
  for (const t of TACTICS) if ((kinds[t] ?? 0) > TACTIC_COPIES) issues.push({ kind: "tacticCopies", tactic: t });
  return issues;
}

// Can this card join the deck without breaking a cap or the size limit?
export function canAdd(units: Capped[], card: Capped): boolean {
  if (units.length >= DECK_SIZE) return false;
  const max = RARITY_CAP[card.rarity];
  if (max !== undefined && units.filter((u) => u.rarity === card.rarity).length >= max) return false;
  const a = abilityFor(card);
  return !a || (abilityCounts(units)[a] ?? 0) < ABILITY_MAX;
}

export function canAddTactic(tactics: Tactic[], t: Tactic): boolean {
  return tactics.length < TACTIC_MAX && tactics.filter((x) => x === t).length < TACTIC_COPIES;
}

// The strongest legal deck from what you own (used until you build your own).
export function autoList(owned: CardData[]): DeckList {
  const units: CardData[] = [];
  for (const c of [...owned].sort((a, b) => b.pow - a.pow || a.number - b.number)) {
    if (canAdd(units, c)) units.push(c);
    if (units.length === DECK_SIZE) break;
  }
  return { cards: units.map((c) => c.id), tactics: DEFAULT_TACTICS };
}

// how much POW a card of the AI's series is worth on top of its own (~2 strength, about what a bond adds):
// a series rare beats a slightly stronger rare from elsewhere, a series common never beats a rare
const SERIES_BONUS = 12;
// a bonus no POW gap beats: the deck takes every card of its series it can before any other
export const ONLY_SERIES = 100;

// The computer's deck: the strongest legal deck from the pool, leaning on its series so Kizuna bonds
// and Gathers fire. Decoy replaces Clear.
export function aiDeck(pool: CardData[], series: number[], bonus = SERIES_BONUS): DeckCard[] {
  const pick = (c: CardData) => c.pow + (series.includes(c.seriesId) ? bonus : 0);
  const units: CardData[] = [];
  for (const c of [...pool].sort((a, b) => pick(b) - pick(a) || a.number - b.number)) {
    if (canAdd(units, c)) units.push(c);
    if (units.length === DECK_SIZE) break;
  }
  const tactics: Tactic[] = DEFAULT_TACTICS.map((t) => (t === "clear" ? "decoy" : t));
  return [...units.map(toUnit), ...tactics.map((tactic) => ({ kind: "tactic" as const, tactic }))];
}

// Keeps only cards you still own (once each) and known tactics.
export function sanitize(list: DeckList, owned: Map<number, CardData>): DeckList {
  return {
    cards: [...new Set(list.cards)].filter((id) => owned.has(id)),
    tactics: list.tactics.filter((t) => TACTICS.includes(t)),
  };
}

export function toDeck(list: DeckList, owned: Map<number, CardData>): DeckCard[] {
  const units = list.cards.map((id) => owned.get(id)).filter((c): c is CardData => !!c);
  return [...units.map(toUnit), ...list.tactics.map((tactic) => ({ kind: "tactic" as const, tactic }))];
}

// Checks a deck received over the wire (the host checks the guest's).
export function deckOk(deck: DeckCard[]): boolean {
  const units = deck.filter((c) => c.kind === "unit");
  const tactics = deck.flatMap((c) => (c.kind === "tactic" ? [c.tactic] : []));
  if (units.length + tactics.length !== deck.length) return false;
  if (new Set(units.map((u) => u.cardId)).size !== units.length) return false;
  return deckIssues(units, tactics).length === 0;
}
