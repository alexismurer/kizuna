import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createServerClient: vi.fn() }));

import { pickHandSeries, ArcadeError, type Genre } from "@/lib/arcade/server";
import { rng } from "@/lib/arcade/rng";

const GENRES: Genre[] = ["battle", "fantasy", "romance", "slice_of_life", "thrills", "scifi_sport"];
const pool = (n: number, opts: { genres?: number; size?: number } = {}) =>
  Array.from({ length: n }, (_, s) => ({
    seriesId: s + 1,
    genre: opts.genres ? GENRES[s % opts.genres] : undefined,
    ids: Array.from({ length: opts.size ?? 7 }, (_, i) => (s + 1) * 100 + i),
  }));

describe("pickHandSeries", () => {
  it("picks 8 series × 5 ids", () => {
    const ids = pickHandSeries(pool(12), rng(1));
    expect(ids).toHaveLength(40);
    expect(new Set(ids).size).toBe(40);
    expect(new Set(ids.map((i) => Math.floor(i / 100))).size).toBe(8);
  });

  it("spreads genres when it can (≥4 of 6 from a pool of 12 series over 5 genres)", () => {
    const p = pool(12, { genres: 5 });
    for (let seed = 1; seed <= 20; seed++) {
      const ids = pickHandSeries(p, rng(seed));
      const genres = new Set(ids.map((i) => p.find((s) => s.seriesId === Math.floor(i / 100))!.genre));
      expect(genres.size).toBeGreaterThanOrEqual(4);
    }
  });

  it("same rng gives the same ids", () => {
    expect(pickHandSeries(pool(12, { genres: 5 }), rng(9))).toEqual(pickHandSeries(pool(12, { genres: 5 }), rng(9)));
  });

  it("throws not_enough_cards with 7 usable series", () => {
    expect(() => pickHandSeries(pool(7), rng(1))).toThrow(ArcadeError);
    expect(() => pickHandSeries(pool(7), rng(1))).toThrow("not_enough_cards");
  });

  it("ignores series with fewer than 5 ids", () => {
    const p = [...pool(7), { seriesId: 99, ids: [1, 2, 3, 4] }];
    expect(() => pickHandSeries(p, rng(1))).toThrow("not_enough_cards");
    expect(pickHandSeries([...p, ...pool(9).slice(7)], rng(1))).toHaveLength(40);
  });

  it("still builds when the catalog has fewer than 4 genres", () => {
    const ids = pickHandSeries(pool(8, { genres: 2 }), rng(3));
    expect(ids).toHaveLength(40);
  });
});
