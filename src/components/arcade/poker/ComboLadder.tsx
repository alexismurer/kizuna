"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useFormatter, useTranslations } from "next-intl";
import { HAND_ORDER, HANDS, type HandName } from "@/lib/arcade/poker/engine";
import { PERKS, type Perk } from "@/lib/arcade/poker/perks";

// what a combo is worth before the card bonus, with the "double pairs" perk counted
export const comboPoints = (h: HandName, perks: Perk[]) =>
  HANDS[h].points * (perks.some((p) => p.id === "pairs_x2") && (h === "pair" || h === "two_pairs") ? PERKS.pairs_x2.value : 1);

// Every combo with what it is and what it's worth, best first. The one the picked
// cards make lights up. Compact: a one-line strip that opens on tap (mobile).
export function ComboLadder({ active, perks, compact }: { active: HandName | null; perks: Perk[]; compact: boolean }) {
  const tp = useTranslations("arcade.poker");
  const format = useFormatter();
  const [open, setOpen] = useState(false);

  const list = (
    <ul className="flex flex-col gap-1">
      {HAND_ORDER.map((h) => {
        const on = h === active;
        return (
          <li key={h} aria-current={on ? "true" : undefined} className="relative flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5">
            {on && (
              <motion.span
                layoutId="pk-ladder-on"
                className="absolute inset-0 rounded-lg border border-legendary/70 bg-legendary/15"
                style={{ boxShadow: "0 0 18px -6px var(--color-legendary)" }}
                transition={{ type: "spring", stiffness: 500, damping: 35 }}
              />
            )}
            <span className="relative min-w-0">
              <b className={`block text-sm leading-tight ${on ? "text-white" : ""}`}>{tp(`hand.${h}`)}</b>
              <span className="block text-[11px] leading-snug text-common">{tp(`handText.${h}`)}</span>
            </span>
            <span className="relative flex shrink-0 flex-col items-end leading-none">
              <span className={`font-mono text-sm font-bold ${on ? "text-legendary" : "text-rare"}`}>{format.number(comboPoints(h, perks))}</span>
              <span className="mt-0.5 text-[10px] text-common">{tp("plusCards")}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );

  if (!compact) {
    return (
      <aside className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-black/25 p-2">
        <p className="px-2.5 pt-1 text-xs font-semibold tracking-wide text-common uppercase">{tp("handsTable")}</p>
        {list}
        <p className="px-2.5 pb-1 text-[11px] leading-snug text-common">{tp("ladderNote")}</p>
      </aside>
    );
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-black/25">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-10 w-full items-center gap-2 px-3 text-left">
        <span className="text-xs font-semibold tracking-wide text-common uppercase">{tp("handsTable")}</span>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={active ?? "none"}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.15 }}
            className="min-w-0 flex-1 truncate text-sm font-bold"
          >
            {active && (
              <>
                {tp(`hand.${active}`)} <span className="font-mono text-legendary">{format.number(comboPoints(active, perks))}</span> <span className="text-[10px] font-normal text-common">{tp("plusCards")}</span>
              </>
            )}
          </motion.span>
        </AnimatePresence>
        <ChevronDown className={`h-4 w-4 shrink-0 text-common transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden px-1 pb-1">
            {list}
            <p className="px-2.5 py-1 text-[11px] leading-snug text-common">{tp("ladderNote")}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
