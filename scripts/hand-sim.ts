// Tuning sim for Hand: npx tsx scripts/hand-sim.ts
// Plays 5000 seeded games with a simple bot over synthetic decks, then prints combo odds,
// clear rates per round and score percentiles. Use it to retune TUNE / HANDS / stars.
import { bestHands, discard, HAND_ORDER, HANDS, play, pickPerk, startPoker, TUNE, type HandName, type PkCard, type PkState } from "../src/lib/arcade/poker/engine";
import { ARCADE } from "../src/lib/arcade/registry";
import { rng, shuffle } from "../src/lib/arcade/rng";
import type { Rarity } from "../src/lib/game/types";

const GAMES = 5000;
// try numbers without editing the engine: HAND_TUNE='{"HANDS":{"pair":{"points":9,"mult":1}},"TUNE":{"targets":[200,400,700]}}'
const o = JSON.parse(process.env.HAND_TUNE ?? "{}");
for (const [k, v] of Object.entries(o.HANDS ?? {})) Object.assign(HANDS[k as HandName], v);
Object.assign(TUNE, o.TUNE ?? {});
const GENRES = ["battle", "fantasy", "romance", "slice_of_life", "thrills", "scifi_sport"] as const;
const RARITIES: [Rarity, number][] = [["common", 0.4], ["uncommon", 0.25], ["rare", 0.18], ["epic", 0.1], ["legendary", 0.05], ["mythic", 0.02]];
// pow comes from catalog rank (99 - 58 × rank share, see scripts/import-anilist/derive.ts);
// assume a 2000-card catalog and draw a rank inside the rarity's band
const TOTAL = 2000;
const BAND: Record<Rarity, [number, number]> = { mythic: [1, 205], legendary: [206, 400], epic: [401, 700], rare: [701, 1000], uncommon: [1001, 1500], common: [1501, 2000] };

function makeBase(seed: number): PkCard[] {
  const r = rng(seed);
  let genres: string[];
  do genres = Array.from({ length: 8 }, () => GENRES[Math.floor(r() * GENRES.length)]);
  while (new Set(genres).size < 4);
  const cards: PkCard[] = [];
  for (let s = 0; s < 8; s++)
    for (let k = 0; k < 5; k++) {
      let x = r(), rarity = RARITIES[0][0];
      for (const [name, p] of RARITIES) { if (x < p) { rarity = name; break; } x -= p; }
      const [lo, hi] = BAND[rarity];
      const rank = lo + Math.floor(r() * (hi - lo + 1));
      cards.push({ id: s * 5 + k, name: `c${s}-${k}`, rarity, imageUrl: null, series: `s${s}`, seriesId: s, genre: genres[s] as PkCard["genre"], pow: Math.round(99 - (58 * (rank - 1)) / (TOTAL - 1)) });
    }
  return cards;
}

const STRONG = new Set<HandName>(["five_of_a_series", "four_of_a_kind", "flush", "full_house", "three_of_a_kind"]);

function step(s: PkState): PkState {
  const best = bestHands(s.hand, s.perks, 1)[0];
  const last = s.handsLeft === 1;
  if (best && (STRONG.has(best.hand) || s.discardsLeft === 0 || last)) return play(s, best.idx);
  if (s.discardsLeft > 0) {
    const count = new Map<number, number>();
    for (const c of s.hand) count.set(c.seriesId, (count.get(c.seriesId) ?? 0) + 1);
    const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const out = s.hand.map((c, i) => (c.seriesId === top ? -1 : i)).filter((i) => i >= 0).slice(0, 5);
    if (out.length) return discard(s, out);
  }
  if (best) return play(s, best.idx);
  const strongest = s.hand.reduce((bi, c, i) => (c.pow > s.hand[bi].pow ? i : bi), 0);
  return play(s, [strongest]);
}

const pct = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor((a.length * p) / 100))];

const odds: Record<string, number> = {};
const reached = [0, 0, 0];
const cleared = [0, 0, 0];
const scores: number[] = [];
for (let g = 0; g < GAMES; g++) {
  const base = makeBase(g * 7919 + 1);
  let s = startPoker(base, 1000 + g);
  for (const h of new Set(bestHands(s.hand, [], 99).map((b) => b.hand))) odds[h] = (odds[h] ?? 0) + 1;
  reached[0]++;
  for (let guard = 0; !s.over && guard < 500; guard++) {
    if (s.offer) {
      cleared[s.round - 1]++;
      s = pickPerk(s, 0);
      reached[s.round - 1]++;
    } else s = step(s);
  }
  if (s.cleared === TUNE.rounds) cleared[2]++;
  scores.push(s.score);
}
scores.sort((a, b) => a - b);
console.log("Odds of a combo being available in a fresh 8-card hand:");
for (const h of HAND_ORDER) if (h !== "high_card") console.log(`  ${h.padEnd(18)} ${(((odds[h] ?? 0) / GAMES) * 100).toFixed(1)}%`);
console.log("Clear rate per round (of all games):");
cleared.forEach((c, i) => console.log(`  round ${i + 1}: ${((c / GAMES) * 100).toFixed(1)}%  (of those reaching it: ${((c / reached[i]) * 100).toFixed(1)}%)`));
console.log(`Score percentiles: p25 ${pct(scores, 25)}, p50 ${pct(scores, 50)}, p75 ${pct(scores, 75)}, p90 ${pct(scores, 90)}, max ${scores[scores.length - 1]}`);
ARCADE["daily-hand"].stars.forEach((t, i) => console.log(`Star ${i + 1} (${t}): ${((scores.filter((x) => x >= t).length / GAMES) * 100).toFixed(1)}% of games`));
