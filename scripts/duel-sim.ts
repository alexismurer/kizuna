// Duel AI check: npx tsx scripts/duel-sim.ts [games] [ms]
// Plays Hard (Monte Carlo) against the greedy AI over synthetic series decks, both seats,
// and prints Hard's win rate, how long its moves take and how often each side passes.
import type { CardData } from "../src/components/card/CardView";
import { chooseAction, chooseHard } from "../src/lib/duel/ai";
import { aiDeck } from "../src/lib/duel/deck";
import { apply, createGame, score, type Side } from "../src/lib/duel/engine";
import type { Rarity } from "../src/lib/game/types";

const games = Number(process.argv[2] ?? 40);
const ms = Number(process.argv[3] ?? 600);

let n = 0;
const RAR: Rarity[] = ["common", "common", "common", "uncommon", "uncommon", "rare", "rare", "epic", "legendary", "mythic"];
const pool = (series: number): CardData[] =>
  Array.from({ length: 60 }, (_, i) => {
    n += 1;
    const rarity = RAR[i % RAR.length];
    const pow = 45 + RAR.indexOf(rarity) * 5 + (n % 7);
    return { id: n, number: n, name: `C${n}`, nativeName: null, imageUrl: null, seriesId: series + (i % 4), seriesTitle: "S", rarity, pow, aura: 50 };
  });

let hardWins = 0;
let draws = 0;
const times: number[] = [];
const passes = { hard: 0, greedy: 0, hardMoves: 0, greedyMoves: 0, hardGiveUp: 0, greedyGiveUp: 0, hardAhead: 0, greedyAhead: 0 };
const giveUps: string[] = [];
for (let g = 0; g < games; g++) {
  const a = aiDeck(pool(g * 10), [g * 10, g * 10 + 1]);
  const b = aiDeck(pool(g * 10 + 5), [g * 10 + 5, g * 10 + 6]);
  const hard: Side = (g % 2) as Side;
  let s = createGame({ decks: [a, b], names: ["A", "B"], seed: g * 7919 + 1 });
  s = apply(s, 0, { type: "ready" });
  s = apply(s, 1, { type: "ready" });
  while (s.phase === "play") {
    const t0 = Date.now();
    const move = s.turn === hard ? chooseHard(s, s.turn, { ms }) : chooseAction(s, s.turn);
    if (s.turn === hard) times.push(Date.now() - t0);
    const who = s.turn === hard ? "hard" : "greedy";
    passes[`${who}Moves`] += 1;
    if (move.type === "pass") {
      passes[who] += 1;
      const me = s.players[s.turn], foe = s.players[1 - s.turn];
      const diff = score(s, s.turn) - score(s, (1 - s.turn) as Side);
      // passing while ahead before the other side passed: makes them spend cards
      if (diff > 0 && !foe.passed) passes[`${who}Ahead`] += 1;
      // passing while not ahead, before the other side passed, with cards left: the round is given away
      if (diff <= 0 && !foe.passed && me.hand.length) {
        passes[`${who}GiveUp`] += 1;
        if (who === "hard" && giveUps.length < 12) giveUps.push(`r${s.round} diff ${diff} hand ${me.hand.length} vs ${foe.hand.length} lives ${me.lives}-${foe.lives}`);
      }
    }
    s = apply(s, s.turn, move);
  }
  if (s.winner === hard) hardWins += 1;
  else if (s.winner === null) draws += 1;
}
times.sort((x, y) => x - y);
console.log(`hard won ${hardWins}/${games} (${Math.round((100 * hardWins) / games)}%), draws ${draws}`);
console.log(`move time ms: median ${times[times.length >> 1]}, p95 ${times[Math.floor(times.length * 0.95)]}, max ${times.at(-1)}`);
console.log(passes);
console.log(giveUps.join("\n"));
