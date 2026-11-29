"use client";

import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { AlertTriangle, Ban, Fingerprint, Monitor, Network } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { adminPlayerOverview, type AdminOverview, type FingerprintKind } from "@/lib/actions/admin";
import { errorText, eyebrow, Tile } from "./ui";

// Everything the database knows about a player, for moderators to spot alts and abuse.
// Names of linked accounts and trade partners open that player's drawer.
export function PlayerInsights({ playerId, onOpenPlayer }: { playerId: string; onOpenPlayer: (id: string) => void }) {
  const t = useTranslations("admin.insights");
  const format = useFormatter();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(Date.now);

  useEffect(() => {
    let live = true;
    adminPlayerOverview(playerId).then((r) => {
      if (!live) return;
      if (r.ok) setData(r.data);
      else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, [playerId]);

  if (error) return <p className={errorText}>{t("loadError")}</p>;
  if (!data) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label={t("loading")}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-xl bg-white/[0.04]" />
        ))}
      </div>
    );
  }

  const n = (v: number) => format.number(v);
  const signed = (v: number) => (v > 0 ? `+${n(v)}` : n(v));
  const ago = (iso: string | null) => (iso ? format.relativeTime(new Date(iso), now) : t("never"));
  const { trades, market, boss, social, fingerprints } = data;
  const kindChip = (k: FingerprintKind) => (
    <span key={k} className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-1.5 py-px text-[10px] font-bold uppercase text-red-300">
      {k === "ip" ? <Network className="h-3 w-3" aria-hidden /> : <Monitor className="h-3 w-3" aria-hidden />}
      {t(`kinds.${k}`)}
    </span>
  );
  const name = (id: string, username: string, bannedAt: string | null) => (
    <button type="button" onClick={() => onOpenPlayer(id)} className="inline-flex min-w-0 items-center gap-1 truncate font-bold text-white underline-offset-2 hover:underline">
      {bannedAt && <Ban className="h-3 w-3 shrink-0 text-red-300" aria-label={t("banned")} />}
      <span className="truncate">{username}</span>
    </button>
  );

  const sections: React.ReactNode[] = [
    // linked accounts first: it is the reason this view exists
    <section key="linked" className="flex flex-col gap-2">
      <p className={eyebrow}>{t("linked.title")}</p>
      {data.linked.length > 0 ? (
        <ul className="flex flex-col gap-1.5 rounded-xl border border-red-500/30 bg-red-500/[0.06] p-2.5">
          <li className="flex items-center gap-1.5 text-xs font-semibold text-red-200">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
            {t("linked.warning", { count: data.linked.length })}
          </li>
          {data.linked.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              {name(l.id, l.username, l.bannedAt)}
              {l.kinds.map(kindChip)}
              <span className="ml-auto text-xs text-white/50">
                {l.trades > 0 ? t("linked.trades", { count: l.trades }) : ago(l.lastAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-border bg-bg/60 px-3 py-2 text-sm text-white/50">
          {fingerprints.firstAt ? t("linked.none", { since: format.dateTime(new Date(fingerprints.firstAt), { dateStyle: "medium" }) }) : t("linked.noData")}
        </p>
      )}
    </section>,

    <section key="trades" className="flex flex-col gap-2">
      <p className={eyebrow}>{t("trades.title")}</p>
      <dl className="grid grid-cols-2 gap-2">
        <Tile label={t("trades.accepted")} value={n(trades.accepted)} sub={t("trades.split", { proposed: trades.proposed, received: trades.received })} color="var(--color-rare)" />
        <Tile label={t("trades.partners")} value={n(trades.partners)} sub={trades.lastAt ? ago(trades.lastAt) : undefined} />
        <Tile label={t("trades.valueIn")} value={n(trades.valueIn)} sub={t("trades.cards", { count: trades.cardsIn })} color="var(--color-uncommon)" />
        <Tile label={t("trades.valueOut")} value={n(trades.valueOut)} sub={t("trades.cards", { count: trades.cardsOut })} />
        <Tile label={t("trades.currencyNet")} value={signed(trades.currencyNet)} color="var(--color-legendary)" />
        <Tile label={t("trades.declined")} value={n(trades.declined)} sub={t("trades.open", { count: trades.open })} />
      </dl>
      {data.topPartners.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-semibold text-white/55">{t("trades.top")}</p>
          {data.topPartners.map((p) => {
            const total = p.valueIn + p.valueOut + Math.abs(p.currencyNet);
            const inShare = total > 0 ? (p.valueIn + Math.max(p.currencyNet, 0)) / total : 0.5;
            return (
              <div key={p.id} className="rounded-xl border border-border bg-bg/60 px-3 py-2">
                <div className="flex items-center gap-2 text-sm">
                  {name(p.id, p.username, p.bannedAt)}
                  {p.linked && <span className="rounded-full bg-red-500/15 px-1.5 py-px text-[10px] font-bold uppercase text-red-300">{t("kinds.linked")}</span>}
                  <span className="ml-auto shrink-0 font-mono text-xs text-white/60">{t("linked.trades", { count: p.trades })}</span>
                </div>
                <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-white/10" title={t("trades.flowHint")}>
                  <motion.span className="bg-uncommon" initial={{ width: 0 }} animate={{ width: `${inShare * 100}%` }} transition={{ duration: 0.6, ease: "easeOut" }} />
                </div>
                <p className="mt-1 flex justify-between text-[11px] text-white/50">
                  <span>{t("trades.got", { value: n(p.valueIn), cards: p.cardsIn })}</span>
                  <span>{t("trades.gave", { value: n(p.valueOut), cards: p.cardsOut })}</span>
                </p>
                {p.currencyNet !== 0 && <p className="text-[11px] text-white/50">{t("trades.coins", { value: signed(p.currencyNet) })}</p>}
              </div>
            );
          })}
        </div>
      )}
    </section>,

    <section key="market" className="flex flex-col gap-2">
      <p className={eyebrow}>{t("market.title")}</p>
      <dl className="grid grid-cols-2 gap-2">
        <Tile label={t("market.sold")} value={n(market.listingsSold + market.auctionsSold)} sub={t("market.coins", { value: n(market.listingsRevenue + market.auctionsRevenue) })} color="var(--color-legendary)" />
        <Tile label={t("market.bought")} value={n(market.listingsBought + market.auctionsWon)} sub={t("market.coins", { value: n(market.listingsSpent + market.auctionsSpent) })} />
        <Tile label={t("market.bids")} value={n(market.bids)} sub={t("market.listed", { count: market.listingsOpen })} />
        <Tile label={t("market.orders")} value={n(market.ordersFilled)} sub={t("market.soldInto", { count: market.ordersSoldInto })} />
      </dl>
      {market.topSeller && market.topSeller.count > 1 && (
        <p className="text-xs text-white/55">{t("market.topSeller", { name: market.topSeller.username, count: market.topSeller.count, value: n(market.topSeller.spent) })}</p>
      )}
    </section>,

    <section key="boss" className="flex flex-col gap-2">
      <p className={eyebrow}>{t("boss.title")}</p>
      <dl className="grid grid-cols-2 gap-2">
        <Tile label={t("boss.damage")} value={n(boss.damage)} sub={boss.secretDamage > 0 ? t("boss.secret", { value: n(boss.secretDamage) }) : undefined} color="var(--color-mythic)" />
        <Tile label={t("boss.best")} value={n(boss.best)} sub={boss.bestRank ? t("boss.rank", { rank: boss.bestRank }) : undefined} />
        <Tile label={t("boss.weeks")} value={n(boss.weeks)} />
        <Tile label={t("boss.claims")} value={n(boss.claims)} />
      </dl>
      {boss.recent.length > 0 && (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-bg/60 text-xs">
          {boss.recent.map((b) => (
            <li key={b.week} className="flex items-center gap-2 px-3 py-1.5">
              <span className="w-20 shrink-0 text-white/45">{format.dateTime(new Date(b.week), { dateStyle: "short" })}</span>
              <span className="min-w-0 flex-1 truncate">{b.card}</span>
              <span className="font-mono">{n(b.damage)}</span>
              <span className="w-10 text-right font-mono text-white/50">#{b.rank}</span>
            </li>
          ))}
        </ul>
      )}
    </section>,

    <section key="games" className="flex flex-col gap-2">
      <p className={eyebrow}>{t("games.title")}</p>
      {data.games.length + data.arcade.length === 0 ? (
        <p className="text-sm text-white/45">{t("games.none")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-bg/60 text-xs">
          {data.games.map((g) => (
            <li key={`${g.game}-${g.mode}`} className="flex items-center gap-2 px-3 py-1.5">
              <span className="min-w-0 flex-1 truncate font-semibold capitalize">{g.game}</span>
              <span className="text-white/45">{t(`games.modes.${g.mode === "friend" ? "friend" : "ai"}`)}</span>
              <span className="font-mono">{t("games.record", { w: g.wins, l: g.losses, d: g.draws })}</span>
            </li>
          ))}
          {data.arcade.map((a) => (
            <li key={`arcade-${a.game}`} className="flex items-center gap-2 px-3 py-1.5">
              <span className="min-w-0 flex-1 truncate font-semibold capitalize">{a.game}</span>
              <span className="text-white/45">{t("games.runs", { count: a.runs })}</span>
              <span className="font-mono">{t("games.best", { value: n(a.best ?? 0) })}</span>
            </li>
          ))}
        </ul>
      )}
    </section>,

    <section key="social" className="flex flex-col gap-2">
      <p className={eyebrow}>{t("social.title")}</p>
      <dl className="grid grid-cols-3 gap-2">
        <Tile label={t("social.friends")} value={n(social.friends)} sub={social.pendingFriends ? t("social.pending", { count: social.pendingFriends }) : undefined} />
        <Tile label={t("social.chat")} value={n(social.chatMessages)} />
        <Tile label={t("social.dms")} value={n(social.dmsSent)} sub={t("social.dmsReceived", { count: social.dmsReceived })} />
        <Tile label={t("social.missions")} value={n(social.missionsClaimed)} />
        <Tile label={t("social.wishlist")} value={n(social.wishlist)} />
      </dl>
    </section>,

    <section key="economy" className="flex flex-col gap-2">
      <p className={eyebrow}>{t("economy.title")}</p>
      <div className="overflow-hidden rounded-xl border border-border bg-bg/60 text-xs">
        <div className="flex gap-2 border-b border-border px-3 py-1.5 font-semibold uppercase tracking-wider text-white/40">
          <span className="min-w-0 flex-1">{t("economy.kind")}</span>
          <span className="w-12 text-right">{t("economy.count")}</span>
          <span className="w-20 text-right">{t("economy.coins")}</span>
          <span className="w-14 text-right">{t("economy.cards")}</span>
        </div>
        {data.ledger.map((l) => (
          <div key={l.kind} className="flex gap-2 px-3 py-1 font-mono">
            <span className="min-w-0 flex-1 truncate font-sans">{l.kind}</span>
            <span className="w-12 text-right">{n(l.count)}</span>
            <span className={`w-20 text-right ${l.currency < 0 ? "text-red-300" : l.currency > 0 ? "text-uncommon" : "text-white/40"}`}>{signed(l.currency)}</span>
            <span className="w-14 text-right text-white/70">{signed(l.cards)}</span>
          </div>
        ))}
      </div>
      <details className="group rounded-xl border border-border bg-bg/60 text-xs">
        <summary className="cursor-pointer px-3 py-2 font-semibold text-white/70">{t("economy.recent", { count: data.recentLedger.length })}</summary>
        <ul className="divide-y divide-border border-t border-border">
          {data.recentLedger.map((l, i) => (
            <li key={i} className="flex items-center gap-2 px-3 py-1">
              <span className="w-16 shrink-0 text-white/40">{ago(l.at)}</span>
              <span className="min-w-0 flex-1 truncate">
                {l.kind}
                {l.card && <span className="text-white/50"> · {l.card}</span>}
              </span>
              <span className="font-mono">{l.card ? signed(l.cards) : signed(l.currency)}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>,

    <section key="devices" className="flex flex-col gap-2">
      <p className={eyebrow}>{t("devices.title")}</p>
      <p className="flex items-center gap-1.5 text-xs text-white/55">
        <Fingerprint className="h-3.5 w-3.5" aria-hidden />
        {t("devices.summary", { ips: fingerprints.ips, devices: fingerprints.devices.length })}
      </p>
      {fingerprints.devices.length > 0 && (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-bg/60 text-xs">
          {fingerprints.devices.map((d) => (
            <li key={d.short} className="flex items-center gap-2 px-3 py-1.5">
              <Monitor className="h-3.5 w-3.5 shrink-0 text-white/40" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{d.label ?? t("devices.unknown")}</span>
              <span className="font-mono text-white/40">{d.short}</span>
              <span className="w-20 text-right text-white/50">{ago(d.lastAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>,
  ];

  return (
    <div className="flex flex-col gap-4">
      {sections.map((s, i) => (
        <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04, duration: 0.25 }}>
          {s}
        </motion.div>
      ))}
    </div>
  );
}
