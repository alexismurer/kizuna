import { apply, legalActions, other, score, type Action, type GameState, type Side } from "./engine";

type Option = { action: Action; diff: number; cost: number; spy: boolean };

// The computer: plays greedily but tries to keep cards for later rounds.
export function chooseAction(state: GameState, side: Side): Action {
  if (state.phase === "redraw") return { type: "ready" };
  if (state.revives?.length) return bestRevive(state, side);
  const me = state.players[side];
  const foe = state.players[other(side)];
  const diffNow = score(state, side) - score(state, other(side));
  const mustWin = me.lives === 1;

  const options: Option[] = [];
  for (const action of legalActions(state, side)) {
    if (action.type !== "play") continue;
    const card = me.hand.find((c) => c.uid === action.uid)!;
    const after = settle(apply(state, side, action), side);
    const diff = score(after, side) - score(after, other(side));
    const cost = card.kind === "unit" ? card.base : 5;
    // a card that draws (spy) is worth more than its strength suggests
    const spy = card.kind === "unit" && card.ability === "spy";
    options.push({ action, diff, cost, spy });
  }
  if (!options.length) return { type: "pass" };

  const winning = options.filter((o) => o.diff > 0).sort((a, b) => a.cost - b.cost || b.diff - a.diff);
  const best = [...options].sort((a, b) => score2(b) - score2(a))[0];

  if (foe.passed) {
    if (diffNow > 0) return { type: "pass" };
    if (winning.length) return winning[0].action;
    // can't win this round: save the cards unless losing it ends the match
    return mustWin ? best.action : { type: "pass" };
  }

  // early on, a spy is almost always a good play
  const spy = options.find((o) => o.spy);
  if (spy && me.hand.length > 2 && !mustWin) return spy.action;

  // comfortably ahead with no fewer cards: make the opponent spend theirs
  if (!mustWin && diffNow >= 10 && me.hand.length >= foe.hand.length) return { type: "pass" };
  // far behind in round 1 with fewer cards: give the round away
  if (state.round === 1 && diffNow <= -20 && me.hand.length < foe.hand.length) return { type: "pass" };

  if (diffNow <= 0 && winning.length && !mustWin) return winning[0].action;
  if (best.diff <= diffNow && !mustWin) return { type: "pass" };
  return best.action;
}

// gain per card spent: playing everything at once is rarely right
function score2(o: Option): number {
  return o.diff - o.cost * 0.4 + (o.spy ? 6 : 0);
}

// a Healer waiting on the board: bring back whoever helps the score most
function bestRevive(state: GameState, side: Side): Action {
  const gain = (a: Action) => {
    const after = settle(apply(state, side, a), side);
    return score(after, side) - score(after, other(side));
  };
  return legalActions(state, side).reduce((best, a) => (gain(a) > gain(best) ? a : best));
}

// plays out any Healer picks a move leaves waiting, so the move is judged with them
function settle(state: GameState, side: Side): GameState {
  let s = state;
  while (s.revives?.length && s.turn === side && s.phase === "play") {
    const [first] = legalActions(s, side);
    if (!first) break;
    s = apply(s, side, first);
  }
  return s;
}

// Easy and Normal play chooseAction (Easy with the starter deck), Hard plays chooseHard
export type Level = "easy" | "normal" | "hard";
export const LEVELS: Level[] = ["easy", "normal", "hard"];

// ---------- Hard: Monte Carlo over the moves it could make ----------

type Budget = { ms?: number; playouts?: number; rand?: () => number };

// Tries each move many times: every playout deals the opponent's unseen cards (hand + deck) at random,
// reshuffles its own deck, then plays the match out greedily for both sides. The move that wins most
// playouts is chosen (UCB spreads the tries). It never looks at the real hidden cards.
export function chooseHard(state: GameState, side: Side, { ms = 600, playouts = Infinity, rand = Math.random }: Budget = {}): Action {
  if (state.phase !== "play" || state.revives?.length) return chooseAction(state, side);
  const moves = prune(state, side, legalActions(state, side));
  if (moves.length <= 1) return moves[0] ?? { type: "pass" };

  const wins = moves.map(() => 0);
  const tries = moves.map(() => 0);
  const end = Date.now() + ms;
  let total = 0;
  while (total < playouts && (total < moves.length || Date.now() < end)) {
    // every move once, then the one with the best upper bound
    let i = total < moves.length ? total : 0;
    if (total >= moves.length) {
      let best = -1;
      moves.forEach((_, j) => {
        const ucb = wins[j] / tries[j] + Math.sqrt((2 * Math.log(total)) / tries[j]);
        if (ucb > best) [best, i] = [ucb, j];
      });
    }
    wins[i] += playout(apply(deal(state, side, rand), side, moves[i]), side, rand);
    tries[i] += 1;
    total += 1;
  }
  let pick = 0;
  moves.forEach((_, j) => {
    if (tries[j] > tries[pick] || (tries[j] === tries[pick] && wins[j] > wins[pick])) pick = j;
  });
  if (moves[pick].type !== "pass" || chooseAction(state, side).type === "pass") return moves[pick];
  // The quick playouts are noisy and a pass looks safe in them, so a pass the greedy rules wouldn't
  // make has to clearly beat the best card, or the round gets given away.
  const rate = (j: number) => wins[j] / tries[j];
  let play = -1;
  moves.forEach((m, j) => {
    if (m.type !== "pass" && (play < 0 || rate(j) > rate(play))) play = j;
  });
  return play >= 0 && rate(pick) - rate(play) < PASS_MARGIN ? moves[play] : moves[pick];
}

// how many more playouts out of 100 a pass must win than the best card when the greedy rules would play
const PASS_MARGIN = 0.08;

// a horn on an empty row of yours is never worth a try
function prune(state: GameState, side: Side, moves: Action[]): Action[] {
  const me = state.players[side];
  const out = moves.filter((a) => {
    if (a.type !== "play" || a.row === undefined) return true;
    const card = me.hand.find((c) => c.uid === a.uid);
    return !(card?.kind === "tactic" && card.tactic === "horn") || me.rows[a.row].length > 0;
  });
  return out.length ? out : moves;
}

// one guess at what it can't see: the opponent's hand and deck dealt from the same cards, both decks reshuffled
function deal(state: GameState, side: Side, rand: () => number): GameState {
  const s = structuredClone(state);
  const foe = s.players[other(side)];
  // sorted first, so the guess can't depend on where the real cards are
  const unseen = mix([...foe.hand, ...foe.deck].sort((a, b) => (a.uid < b.uid ? -1 : 1)), rand);
  foe.hand = unseen.slice(0, foe.hand.length);
  foe.deck = unseen.slice(foe.hand.length);
  mix(s.players[side].deck, rand);
  s.seed = Math.floor(rand() * 2 ** 31);
  // the battle log is copied on every move and a playout never reads it
  s.log = [];
  return s;
}

function mix<T>(list: T[], rand: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// plays the match out with the quick policy: 1 for a win, 0.5 for a draw, 0 for a loss
function playout(state: GameState, side: Side, rand: () => number): number {
  let s = state;
  for (let step = 0; s.phase === "play" && step < 200; step++) s = apply(s, s.turn, quick(s, s.turn, rand));
  if (s.phase !== "over") return 0.5;
  return s.winner === side ? 1 : s.winner === null ? 0.5 : 0;
}

// a cheap stand-in for chooseAction (no lookahead): pass when ahead and the other side passed,
// otherwise mostly play a random card, units weighed by strength
function quick(state: GameState, side: Side, rand: () => number): Action {
  if (state.revives?.length) return legalActions(state, side)[0];
  const me = state.players[side];
  const foe = state.players[other(side)];
  const diff = score(state, side) - score(state, other(side));
  const mustWin = me.lives === 1;
  const plays = legalActions(state, side).filter((a) => a.type === "play");
  if (!plays.length) return { type: "pass" };
  const unitOf = (a: Action) => {
    const c = a.type === "play" ? me.hand.find((h) => h.uid === a.uid) : undefined;
    return c?.kind === "unit" ? c : null;
  };
  if (foe.passed) {
    if (diff > 0) return { type: "pass" };
    // the smallest unit that wins it, else all in only when the match is on the line
    const win = plays.filter((a) => (unitOf(a)?.base ?? 0) > -diff).sort((a, b) => unitOf(a)!.base - unitOf(b)!.base)[0];
    if (win) return win;
    return mustWin || rand() < 0.3 ? plays[Math.floor(rand() * plays.length)] : { type: "pass" };
  }
  if (!mustWin && diff >= 10 && me.hand.length >= foe.hand.length && rand() < 0.7) return { type: "pass" };
  const spy = plays.find((a) => unitOf(a)?.ability === "spy");
  if (spy && rand() < 0.7) return spy;
  return plays[Math.floor(rand() * plays.length)];
}
