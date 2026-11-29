import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import messages from "../../messages/en.json";
import type { DeckCard, UnitCard } from "@/lib/duel/cards";
import { apply, createGame, type Action, type GameState, type LogEntry } from "@/lib/duel/engine";

vi.mock("@/lib/actions/games", () => ({
  gameStart: vi.fn().mockResolvedValue({ ok: true, data: "m1" }),
  gameFinish: vi.fn().mockResolvedValue({ ok: true, data: { earned: 0, tickets: 0, today: 0, week: 0 } }),
}));

import { BattleLog, groupLog } from "@/components/duel/board/BattleLog";
import { DuelBoard } from "@/components/duel/DuelBoard";

const unit = (n: number, over: Partial<UnitCard> = {}): DeckCard => ({
  kind: "unit", cardId: n, number: n, name: `Card ${n}`, imageUrl: null, seriesId: n, seriesTitle: `S${n}`,
  rarity: "rare", base: 5, row: 0, ability: null, hero: false, ...over,
});

// side 0 to move, every listed card in hand in order
function game(mine: DeckCard[]): GameState {
  let s = createGame({ decks: [mine, [unit(100), unit(101)]], names: ["Me", "Foe"], seed: 1 });
  for (const p of s.players) {
    p.hand = [...p.hand, ...p.deck].sort((x, y) => Number(x.uid.slice(1)) - Number(y.uid.slice(1)));
    p.deck = [];
  }
  s = apply(apply(s, 0, { type: "ready" }), 1, { type: "ready" });
  s.turn = 0;
  return s;
}

function show(view: GameState) {
  const act = vi.fn<(a: Action) => void>();
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DuelBoard session={{ mode: "ai", view, side: 0, act, error: null, status: "playing" as never, rematch: vi.fn() }} onExit={vi.fn()} />
    </NextIntlClientProvider>,
  );
  return act;
}

afterEach(cleanup);

describe("duel board", () => {
  it("a healer asks which fallen unit comes back", () => {
    const s = game([unit(1, { ability: "medic", name: "Nurse" }), unit(2)]);
    s.players[0].discard = [{ ...(unit(50, { name: "Fallen A" }) as UnitCard), uid: "a50" }, { ...(unit(51, { name: "Fallen B", base: 2 }) as UnitCard), uid: "a51" }];
    const act = show(apply(s, 0, { type: "play", uid: "a0" }));
    expect(screen.getByRole("dialog", { name: "Who comes back?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Fallen B/ }));
    expect(act).toHaveBeenCalledWith({ type: "revive", target: "a51" });
  });

  it("a decoy is played by tapping one of your units", () => {
    let s = game([unit(1, { name: "Front" }), { kind: "tactic", tactic: "decoy" }]);
    s = apply(s, 0, { type: "play", uid: "a0" });
    s.turn = 0;
    const act = show(s);
    fireEvent.click(screen.getByRole("button", { name: "Decoy" }));
    expect(screen.getByText("Tap one of your units")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Front/ }));
    expect(act).toHaveBeenCalledWith({ type: "play", uid: "a1", row: undefined, target: "a0" });
  });

  it("a played decoy shows on the board as the Decoy card", () => {
    let s = game([unit(1, { name: "Front" }), { kind: "tactic", tactic: "decoy" }, unit(3)]);
    s = apply(s, 0, { type: "play", uid: "a0" });
    s.turn = 0;
    s = apply(s, 0, { type: "play", uid: "a1", target: "a0" });
    show(s);
    expect(screen.getByLabelText("Decoy")).toBeInTheDocument();
    // Front is back in the hand
    expect(screen.getByRole("button", { name: /^Front/ })).toBeInTheDocument();
  });
});

describe("battle log", () => {
  it("groups each move with what its abilities set off, without repeating gathered cards", () => {
    const log: LogEntry[] = [
      { kind: "play", side: 0, card: "Naruto", row: 0 },
      { kind: "muster", side: 0, count: 2, cards: ["Sakura", "Kiba"], by: "Naruto" },
      { kind: "play", side: 0, card: "Sakura", row: 1, via: "gather" },
      { kind: "play", side: 0, card: "Kiba", row: 2, via: "gather", spy: true },
      { kind: "draw", side: 0, count: 2 },
      { kind: "pass", side: 1 },
    ];
    expect(groupLog(log).map((g) => [g.head.kind, g.subs.map((e) => e.kind)])).toEqual([
      ["play", ["muster", "play", "draw"]],
      ["pass", []],
    ]);
  });
});

describe("battle log lines", () => {
  it("names the card whose ability did it", () => {
    const s = game([unit(1)]);
    s.log = [
      { kind: "play", side: 0, card: "Iruka", row: 0 },
      { kind: "muster", side: 0, count: 2, cards: ["Sakura", "Kiba"], by: "Iruka" },
      { kind: "play", side: 0, card: "Kakashi", row: 0 },
      { kind: "revive", side: 0, card: "Sakura", by: "Kakashi" },
    ];
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <BattleLog state={s} side={0} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText((_, el) => el?.tagName === "SPAN" && el.textContent === "Iruka's Gather calls Sakura, Kiba from the deck")).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.tagName === "SPAN" && el.textContent === "Kakashi's Healer brings back Sakura")).toBeInTheDocument();
  });
});
