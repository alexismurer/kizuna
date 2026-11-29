import type { Rarity } from '@/lib/game/types'

// the top MYTHIC_COUNT ranks are mythic; the other tiers are a share of the catalog
export const MYTHIC_COUNT = 205

const RARITY_STEPS: [number, Rarity][] = [
  [0.1, 'legendary'],
  [0.25, 'epic'],
  [0.5, 'rare'],
  [0.75, 'uncommon'],
]

export function rarityForRank(rank: number, total: number): Rarity {
  if (rank <= MYTHIC_COUNT) return 'mythic'
  for (const [p, rarity] of RARITY_STEPS) {
    if (rank <= Math.ceil(total * p)) return rarity
  }
  return 'common'
}

export function statsForRank(rank: number, total: number): { pow: number; aura: number } {
  const p = total > 1 ? (rank - 1) / (total - 1) : 0
  return {
    pow: Math.round(99 - 58 * p),
    aura: Math.round(38 + 48 * (1 - p) ** 3),
  }
}

const TAG_THEMES: Record<string, string> = {
  Shounen: 'shonen',
  Seinen: 'seinen',
  Shoujo: 'shojo',
  Isekai: 'isekai',
}
const GENRE_THEMES: Record<string, string> = { Sports: 'sports', Mecha: 'mecha' }
const GENDER_THEMES: Record<string, string> = { Female: 'female', Male: 'male' }

// AniList tags carry a relevance rank (0-100); weak ones (Bleach is "Isekai" at 50%) are noise.
const MIN_TAG_RANK = 70

export function themesFor(
  media: { genres: string[]; tags: { name: string; rank: number; isMediaSpoiler: boolean; isGeneralSpoiler: boolean }[] },
  gender: string | null,
): string[] {
  const out: string[] = []
  for (const t of media.tags) {
    if (t.rank < MIN_TAG_RANK || t.isMediaSpoiler || t.isGeneralSpoiler) continue
    if (TAG_THEMES[t.name]) out.push(TAG_THEMES[t.name])
  }
  for (const g of media.genres) if (GENRE_THEMES[g]) out.push(GENRE_THEMES[g])
  if (gender && GENDER_THEMES[gender]) out.push(GENDER_THEMES[gender])
  return [...new Set(out)]
}

export type Genre = 'battle' | 'fantasy' | 'romance' | 'slice_of_life' | 'thrills' | 'scifi_sport'

// One genre per series, from its AniList genres, first rule that matches wins.
// Action comes early so the big fighting series land in Battle, as players expect.
export function genreFor(genres: string[]): Genre {
  const has = (...gs: string[]) => gs.some((g) => genres.includes(g))
  if (has('Sports', 'Mecha', 'Sci-Fi')) return 'scifi_sport'
  if (has('Action')) return 'battle'
  if (has('Horror', 'Psychological', 'Mystery', 'Thriller')) return 'thrills'
  if (has('Romance')) return 'romance'
  if (has('Fantasy', 'Supernatural', 'Adventure')) return 'fantasy'
  return 'slice_of_life'
}
