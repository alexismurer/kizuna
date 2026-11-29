"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { ArrowLeftRight, Ban, Monitor, Network } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import type { AdminTradePair } from "@/lib/actions/admin";
import { AdminSection, secondary } from "./ui";

const PAGE = 20;

// Pairs of players whose accepted trades mostly flow one way, most suspicious first:
// pairs sharing an IP or device on top, then by one-sidedness x value moved.
export function TradePairsPanel({ initial }: { initial: AdminTradePair[] }) {
  const t = useTranslations("admin.tradePairs");
  const format = useFormatter();
  const [onlyLinked, setOnlyLinked] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [now] = useState(Date.now);
  const list = onlyLinked ? initial.filter((p) => p.linked.length > 0) : initial;
  const n = (v: number) => format.number(v);

  const who = (p: { username: string; bannedAt: string | null }) => (
    <span className="inline-flex min-w-0 items-center gap-1 font-bold">
      {p.bannedAt && <Ban className="h-3 w-3 shrink-0 text-red-300" aria-label={t("banned")} />}
      <span className="truncate">{p.username}</span>
    </span>
  );

  return (
    <AdminSection
      id="trades"
      Icon={ArrowLeftRight}
      color="var(--color-rare)"
      title={t("title")}
      description={t("description")}
      actions={
        <label className="flex items-center gap-2 text-sm text-white/70">
          <input type="checkbox" checked={onlyLinked} onChange={(e) => setOnlyLinked(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
          {t("onlyLinked")}
        </label>
      }
    >
      {list.length === 0 ? (
        <p className="py-6 text-center text-sm text-white/45">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {list.slice(0, shown).map((p, i) => {
            const total = p.received + p.returned;
            const share = total > 0 ? p.received / total : 0.5;
            return (
              <motion.li
                key={`${p.receiver.id}-${p.giver.id}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i, 12) * 0.03 }}
                className={`rounded-xl border p-3 ${p.linked.length > 0 ? "border-red-500/35 bg-red-500/[0.05]" : "border-border bg-bg/60"}`}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  {who(p.receiver)}
                  <span className="text-white/40">{t("from")}</span>
                  {who(p.giver)}
                  {p.linked.map((k) => (
                    <span key={k} className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-1.5 py-px text-[10px] font-bold uppercase text-red-300">
                      {k === "ip" ? <Network className="h-3 w-3" aria-hidden /> : <Monitor className="h-3 w-3" aria-hidden />}
                      {t(`kinds.${k}`)}
                    </span>
                  ))}
                  <span className="ml-auto font-mono text-xs text-white/50">
                    {t("trades", { count: p.trades })} · {format.relativeTime(new Date(p.lastAt), now)}
                  </span>
                </div>
                <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-white/10">
                  <motion.span
                    className={p.linked.length > 0 ? "bg-red-400" : "bg-rare"}
                    initial={{ width: 0 }}
                    animate={{ width: `${share * 100}%` }}
                    transition={{ duration: 0.7, ease: "easeOut" }}
                  />
                </div>
                <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-white/55">
                  <span>{t("received", { value: n(p.received), cards: p.cardsReceived })}</span>
                  <span>{t("returned", { value: n(p.returned), cards: p.cardsReturned })}</span>
                  <span className="font-mono font-bold text-white/80">{t("skew", { pct: format.number(p.skew, { style: "percent" }) })}</span>
                </p>
              </motion.li>
            );
          })}
        </ul>
      )}
      {shown < list.length && (
        <button type="button" onClick={() => setShown((s) => s + PAGE)} className={`${secondary} self-center`}>
          {t("more", { left: list.length - shown })}
        </button>
      )}
      <p className="text-xs text-white/40">{t("hint")}</p>
    </AdminSection>
  );
}
