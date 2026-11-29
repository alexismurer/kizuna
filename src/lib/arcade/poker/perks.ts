// Perks offered between rounds of Hand: three picks, one chosen.
import type { Genre } from "../server";
import type { PkCard } from "./engine";

export type PerkId = "extra_play" | "extra_swaps" | "big_hand" | "genre_boost" | "pairs_x2" | "rare_bonus";
export type Perk = { id: PerkId; genre?: Genre };

export const PERKS: Record<PerkId, { value: number }> = {
  extra_play: { value: 1 },
  extra_swaps: { value: 2 },
  big_hand: { value: 9 },
  genre_boost: { value: 1.5 },
  pairs_x2: { value: 2 },
  rare_bonus: { value: 2 },
};

const IDS = Object.keys(PERKS) as PerkId[];

// 3 distinct perks the player doesn't have yet; a genre boost targets a genre in the deck
export function drawOffer(base: PkCard[], taken: Perk[], r: () => number): Perk[] {
  const pool = IDS.filter((id) => !taken.some((p) => p.id === id));
  const out: Perk[] = [];
  while (out.length < 3 && pool.length) {
    const id = pool.splice(Math.floor(r() * pool.length), 1)[0];
    if (id !== "genre_boost") {
      out.push({ id });
      continue;
    }
    const genres = [...new Set(base.map((c) => c.genre))];
    if (genres.length) out.push({ id, genre: genres[Math.floor(r() * genres.length)] });
  }
  return out;
}
