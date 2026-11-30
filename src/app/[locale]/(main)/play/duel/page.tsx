import { Suspense } from "react";
import { PageLoader } from "@/components/PageLoader";
import { setRequestLocale } from "next-intl/server";
import type { CardData } from "@/components/card/CardView";
import { PlayLobby } from "@/components/duel/PlayLobby";
import { starterDeck } from "@/lib/duel/cards";
import { aiDeck } from "@/lib/duel/deck";
import { fetchAll } from "@/lib/supabase/fetchAll";
import type { Rarity } from "@/lib/game/types";
import { createServerClient } from "@/lib/supabase/server";

type CardRow = {
  id: number;
  number: number;
  name: string;
  native_name: string | null;
  image_url: string | null;
  series_id: number;
  rarity: Rarity;
  pow: number;
  aura: number;
  series: { title: string } | null;
};
const COLUMNS = "id, number, name, native_name, image_url, series_id, rarity, pow, aura, series(title)";

// how many cards of each rarity the starter pool holds (the deck takes 25 of them,
// skipping any that would put a 4th card of one ability in it)
const STARTER: [Rarity, number][] = [
  ["common", 12],
  ["uncommon", 8],
  ["rare", 7],
  ["epic", 4],
  ["legendary", 2],
  ["mythic", 1],
];
// the computer's pool on top of its two series: no commons or uncommons (strength 1–5),
// so its deck is the 7 capped cards plus rares, like a well-built collection deck
const AI_POOL: [Rarity, number][] = [
  ["rare", 30],
  ["epic", 6],
  ["legendary", 3],
  ["mythic", 2],
];
// Hard draws each rarity from its strongest cards: a window this many times the count, from the top
const HARD_WINDOW = 4;

const toCard = (c: CardRow): CardData => ({
  id: c.id,
  number: c.number,
  name: c.name,
  nativeName: c.native_name,
  imageUrl: c.image_url,
  seriesId: c.series_id,
  seriesTitle: c.series?.title ?? "",
  rarity: c.rarity,
  pow: c.pow,
  aura: c.aura,
});

export default async function PlayPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 p-3 sm:p-6">
      <Suspense fallback={<PageLoader />}>
        <Lobby />
      </Suspense>
    </main>
  );
}

async function Lobby() {
  const supabase = await createServerClient();
  const { data: claims } = await supabase.auth.getClaims();
  const me = claims?.claims.sub ?? null;

  const [owned, { data: profile }, starterPool, aiSeries, normalPool, hardPool] = await Promise.all([
    // every card you own, for the deck builder (RLS keeps inventory to your own rows)
    fetchAll((from, to) =>
      supabase
        .from("cards")
        .select(`${COLUMNS}, inventory!inner(count)`)
        .gt("inventory.count", 0)
        .order("pow", { ascending: false })
        .order("number")
        .range(from, to),
    ),
    me
      ? supabase.from("player_directory").select("username, avatar_url").eq("id", me).maybeSingle()
      : Promise.resolve({ data: null }),
    loadPool(supabase, STARTER),
    loadAiSeries(supabase),
    loadPool(supabase, AI_POOL),
    loadPool(supabase, AI_POOL, true),
  ]);

  const mine = (owned as unknown as CardRow[]).map(toCard);
  const p = profile as { username?: string; avatar_url?: string | null } | null;
  return (
    <PlayLobby
      me={{ id: me ?? "guest", name: p?.username ?? "Player", avatarUrl: p?.avatar_url ?? null }}
      owned={mine}
      starterDeck={starterDeck(starterPool)}
      aiDecks={{
        normal: aiDeck([...aiSeries.cards, ...normalPool], aiSeries.ids),
        hard: aiDeck([...aiSeries.cards, ...hardPool], aiSeries.ids),
      }}
    />
  );
}

// a random run of cards per rarity; top: only from the strongest of each rarity
async function loadPool(supabase: Awaited<ReturnType<typeof createServerClient>>, mix: [Rarity, number][], top = false): Promise<CardData[]> {
  const lists = await Promise.all(
    mix.map(async ([rarity, n]) => {
      if (top) {
        const from = Math.floor(Math.random() * n * (HARD_WINDOW - 1));
        const { data } = await supabase.from("cards").select(COLUMNS).eq("rarity", rarity).order("pow", { ascending: false }).order("number").range(from, from + n - 1);
        return ((data ?? []) as unknown as CardRow[]).map(toCard);
      }
      const { count } = await supabase.from("cards").select("id", { count: "exact", head: true }).eq("rarity", rarity);
      const from = Math.floor(Math.random() * Math.max(1, (count ?? 0) - n));
      const { data } = await supabase
        .from("cards")
        .select(COLUMNS)
        .eq("rarity", rarity)
        .order("number")
        .range(from, from + n - 1);
      return ((data ?? []) as unknown as CardRow[]).map(toCard);
    }),
  );
  return lists.flat();
}

// the computer plays around two random series (their cards join its pool)
async function loadAiSeries(supabase: Awaited<ReturnType<typeof createServerClient>>): Promise<{ ids: number[]; cards: CardData[] }> {
  const { count } = await supabase.from("cards").select("id", { count: "exact", head: true });
  const picks = await Promise.all(
    [0, 1].map(async () => {
      const at = Math.floor(Math.random() * Math.max(1, count ?? 0));
      const { data } = await supabase.from("cards").select("series_id").order("number").range(at, at);
      return (data?.[0] as { series_id: number } | undefined)?.series_id;
    }),
  );
  const ids = [...new Set(picks.filter((id): id is number => id !== undefined))];
  if (!ids.length) return { ids, cards: [] };
  const { data } = await supabase.from("cards").select(COLUMNS).in("series_id", ids).order("pow", { ascending: false }).limit(80);
  return { ids, cards: ((data ?? []) as unknown as CardRow[]).map(toCard) };
}
