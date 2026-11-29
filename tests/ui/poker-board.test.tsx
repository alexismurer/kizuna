import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Poker } from "@/components/arcade/poker/Poker";
import { pokerAct, pokerPick, pokerStart } from "@/lib/actions/arcade";
import { HANDS, type PkCard, type PkView } from "@/lib/arcade/poker/engine";
import messages from "../../messages/en.json";

vi.mock("@/lib/actions/arcade", () => ({ pokerStart: vi.fn(), pokerAct: vi.fn(), pokerPick: vi.fn(), arcadeRanking: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

afterEach(cleanup);

let n = 1;
const c = (seriesId: number, name: string): PkCard => ({ id: n++, name, rarity: "rare", imageUrl: null, series: `Series ${seriesId}`, seriesId, genre: "battle", pow: 50 });
const hand = [c(1, "Gojo"), c(1, "Itadori"), c(2, "Mai"), c(3, "Marin"), c(4, "Anya"), c(5, "Levi"), c(6, "Rem"), c(7, "Zoro")];
const view: PkView = { v: 2, round: 1, rounds: 3, target: 260, roundScore: 0, perks: [], offer: null, cleared: 0, hand, handsLeft: 4, discardsLeft: 3, score: 0, played: [], over: false, deckLeft: 44 };

const show = (mode: "daily" | "practice") =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Poker mode={mode} best={null} tickets={10} />
    </NextIntlClientProvider>,
  );

describe("Poker board", () => {
  it("previews the hand you pick and plays it", async () => {
    vi.mocked(pokerStart).mockResolvedValue({ ok: true, data: { run: "r1", view, help: [] } });
    vi.mocked(pokerAct).mockResolvedValue({ ok: true, data: { view: { ...view, handsLeft: 3, score: 40, played: [{ round: 1, hand: "pair", score: 40 }] }, help: [] } });
    show("practice");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Play solo/ })));
    expect(screen.getAllByRole("button", { name: /Series \d/ })).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: /Gojo/ }));
    fireEvent.click(screen.getByRole("button", { name: /Itadori/ }));
    expect(screen.getByText("2 of a series")).toBeInTheDocument();
    expect(screen.getByText(`= ${HANDS.pair.points + Math.round(10 * HANDS.pair.mult)}`)).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Play" })));
    expect(pokerAct).toHaveBeenCalledWith("practice", "r1", "play", [0, 1]);
  });

  it("says when today's hand was already played", async () => {
    vi.mocked(pokerStart).mockResolvedValue({ ok: true, data: { run: "r1", view: { ...view, over: true, score: 1119 }, help: [], dailyDone: true } });
    show("daily");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Play solo/ })));
    expect(screen.getByText(/already played today/)).toBeInTheDocument();
    expect(screen.getAllByText("1,119").length).toBeGreaterThan(0);
  });

  it('shows the target bar "Round 1"', async () => {
    vi.mocked(pokerStart).mockResolvedValue({ ok: true, data: { run: "r1", view: { ...view, roundScore: 40 }, help: [] } });
    show("daily");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Play solo/ })));
    expect(screen.getByText(/Round 1/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "260");
  });

  it("highlights the combo of the picked cards in the ladder", async () => {
    vi.mocked(pokerStart).mockResolvedValue({ ok: true, data: { run: "r1", view, help: [] } });
    show("daily");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Play solo/ })));
    const row = (name: string) => screen.getByText(name).closest("li");
    expect(row("2 of a series")).not.toHaveAttribute("aria-current");
    fireEvent.click(screen.getByRole("button", { name: /Gojo/ }));
    fireEvent.click(screen.getByRole("button", { name: /Itadori/ }));
    expect(row("2 of a series")).toHaveAttribute("aria-current", "true");
    expect(row("3 of a series")).not.toHaveAttribute("aria-current");
  });

  it("shows 3 perks when the view has an offer and calls pokerPick with the index", async () => {
    const offer: PkView["offer"] = [{ id: "extra_play" }, { id: "genre_boost", genre: "romance" }, { id: "big_hand" }];
    vi.mocked(pokerStart).mockResolvedValue({ ok: true, data: { run: "r1", view: { ...view, roundScore: 300, cleared: 1, offer }, help: [] } });
    vi.mocked(pokerPick).mockResolvedValue({ ok: true, data: { view: { ...view, round: 2, target: 440, cleared: 1, perks: [offer[1]] }, help: [] } });
    show("daily");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Play solo/ })));
    const perks = within(screen.getByRole("dialog", { name: "Pick a perk" })).getAllByRole("button");
    expect(perks).toHaveLength(3);
    expect(perks[1]).toHaveTextContent("Romance");
    await act(async () => fireEvent.click(perks[1]));
    expect(pokerPick).toHaveBeenCalledWith("daily", "r1", 1);
    expect(screen.getByText(/Round 2/)).toBeInTheDocument();
  });

  it("focuses the first perk and locks Play and Swap while an offer is open", async () => {
    const offer: PkView["offer"] = [{ id: "extra_play" }, { id: "pairs_x2" }, { id: "big_hand" }];
    vi.mocked(pokerStart).mockResolvedValue({ ok: true, data: { run: "r1", view: { ...view, roundScore: 300, cleared: 1, offer }, help: [] } });
    show("daily");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Play solo/ })));
    const perks = within(screen.getByRole("dialog", { name: "Pick a perk" })).getAllByRole("button");
    expect(perks[0]).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: /Gojo/ }));
    expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Swap" })).toBeDisabled();
  });

  it("disables Swap and shows the cards left once the deck is dry", async () => {
    vi.mocked(pokerStart).mockResolvedValue({ ok: true, data: { run: "r1", view: { ...view, deckLeft: 0 }, help: [] } });
    show("daily");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Play solo/ })));
    fireEvent.click(screen.getByRole("button", { name: /Gojo/ }));
    expect(screen.getByRole("button", { name: "Swap" })).toBeDisabled();
    expect(screen.getByText("Deck 0")).toBeInTheDocument();
  });

  it("shows the result when picking a perk ends the run", async () => {
    const offer: PkView["offer"] = [{ id: "extra_play" }, { id: "pairs_x2" }, { id: "big_hand" }];
    vi.mocked(pokerStart).mockResolvedValue({ ok: true, data: { run: "r1", view: { ...view, roundScore: 300, cleared: 1, offer }, help: [] } });
    vi.mocked(pokerPick).mockResolvedValue({ ok: true, data: { view: { ...view, over: true, score: 700 }, help: [], result: { earned: 3, tickets: 12, today: 3, week: 3, best: 700, rank: 1, players: 1, newBest: true, stars: 1 } } });
    show("daily");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Play solo/ })));
    vi.useFakeTimers();
    try {
      await act(async () => fireEvent.click(within(screen.getByRole("dialog", { name: "Pick a perk" })).getAllByRole("button")[0]));
      await act(async () => vi.advanceTimersByTime(2000));
    } finally {
      vi.useRealTimers();
    }
    expect(pokerPick).toHaveBeenCalled();
    expect(screen.getAllByText("700").length).toBeGreaterThan(0);
  });

  it("marks ladder points as a base the cards add to", async () => {
    vi.mocked(pokerStart).mockResolvedValue({ ok: true, data: { run: "r1", view, help: [] } });
    show("daily");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Play solo/ })));
    const row = screen.getByText("2 of a series").closest("li")!;
    expect(row).toHaveTextContent(`${HANDS.pair.points}+ cards`);
  });

  it("shows a perk's text when its chip is tapped", async () => {
    vi.mocked(pokerStart).mockResolvedValue({ ok: true, data: { run: "r1", view: { ...view, perks: [{ id: "big_hand" }] }, help: [] } });
    show("daily");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Play solo/ })));
    expect(screen.queryByText("You hold 9 cards instead of 8.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Bigger hand/ }));
    expect(screen.getByText("You hold 9 cards instead of 8.")).toBeInTheDocument();
  });

  it("on mobile, scrolls the board into view when a run starts and after a perk pick", async () => {
    const mm = (q: string) => ({ matches: true, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    vi.stubGlobal("matchMedia", vi.fn(mm));
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const offer: PkView["offer"] = [{ id: "extra_play" }, { id: "pairs_x2" }, { id: "big_hand" }];
    vi.mocked(pokerStart).mockResolvedValue({ ok: true, data: { run: "r1", view: { ...view, roundScore: 300, cleared: 1, offer }, help: [] } });
    vi.mocked(pokerPick).mockResolvedValue({ ok: true, data: { view: { ...view, round: 2, target: 440, cleared: 1, perks: [offer[0]] }, help: [] } });
    try {
      show("daily");
      await act(async () => fireEvent.click(screen.getByRole("button", { name: /Play solo/ })));
      expect(scroll).toHaveBeenCalledTimes(1);
      await act(async () => fireEvent.click(within(screen.getByRole("dialog", { name: "Pick a perk" })).getAllByRole("button")[0]));
      expect(scroll).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("button", { name: "Play" }).closest(".fixed")).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
