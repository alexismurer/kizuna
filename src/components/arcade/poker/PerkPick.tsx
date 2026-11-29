"use client";

import { useEffect, useRef } from "react";
import { Copy, Gem, Hand, Layers, Repeat, type LucideIcon } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { TUNE } from "@/lib/arcade/poker/engine";
import { PERKS, type Perk, type PerkId } from "@/lib/arcade/poker/perks";
import { usePrefs } from "@/lib/fx/prefs";
import { SEAL } from "./Poker";

const ICON: Record<Exclude<PerkId, "genre_boost">, LucideIcon> = { extra_play: Hand, extra_swaps: Repeat, big_hand: Layers, pairs_x2: Copy, rare_bonus: Gem };
const TINT: Record<Exclude<PerkId, "genre_boost">, string> = {
  extra_play: "var(--color-rare)",
  extra_swaps: "var(--color-rare)",
  big_hand: "var(--color-epic)",
  pairs_x2: "var(--color-accent)",
  rare_bonus: "var(--color-legendary)",
};

export function perkLook(p: Perk): { icon: LucideIcon; color: string } {
  if (p.id === "genre_boost" && p.genre) return SEAL[p.genre];
  if (p.id === "genre_boost") return { icon: Layers, color: "var(--color-epic)" };
  return { icon: ICON[p.id], color: TINT[p.id] };
}

// a perk's name and one-line text, with its numbers and genre filled in
export function usePerkCopy() {
  const tp = useTranslations("arcade.poker.perk");
  const tg = useTranslations("arcade.genres");
  return (p: Perk) => {
    const v = PERKS[p.id].value;
    const genre = p.genre ? tg(p.genre) : "";
    return { name: tp(`${p.id}.name`, { genre }), text: tp(`${p.id}.text`, { n: v, base: TUNE.handSize, genre, pct: Math.round((v - 1) * 100) }) };
  };
}

// The perk choice after a cleared round: three cards flip in, one tap picks.
// There is no way to close it: a perk must be picked to go on.
export function PerkPick({ offer, onPick, busy }: { offer: Perk[]; onPick: (i: number) => void; busy: boolean }) {
  const tp = useTranslations("arcade.poker");
  const copy = usePerkCopy();
  const [prefs] = usePrefs();
  const calm = (useReducedMotion() ?? false) || !prefs.animations;
  const first = useRef<HTMLButtonElement>(null);
  const focused = useRef(false);
  // focus the first perk once, as soon as it can take focus (it's disabled while busy)
  useEffect(() => {
    if (busy || focused.current) return;
    focused.current = true;
    first.current?.focus();
  }, [busy]);
  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={tp("pickPerk")}
      className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 overflow-y-auto bg-black/75 p-4 backdrop-blur-sm"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <div className="text-center">
        <p className="font-display text-2xl font-extrabold">{tp("pickPerk")}</p>
        <p className="text-sm text-common">{tp("pickPerkText")}</p>
      </div>
      <div className="grid w-full max-w-2xl gap-3 sm:grid-cols-3" style={{ perspective: 900 }}>
        {offer.map((p, i) => {
          const { icon: Icon, color } = perkLook(p);
          const { name, text } = copy(p);
          return (
            <motion.button
              key={`${p.id}-${p.genre ?? ""}`}
              ref={i === 0 ? first : undefined}
              type="button"
              disabled={busy}
              onClick={() => onPick(i)}
              initial={calm ? { opacity: 0 } : { rotateY: 90, opacity: 0, y: 20 }}
              animate={{ rotateY: 0, opacity: 1, y: 0 }}
              transition={{ type: "spring", stiffness: 260, damping: 22, delay: calm ? 0 : 0.15 + i * 0.12 }}
              whileHover={calm ? undefined : { y: -6, scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              className="flex items-center gap-3 rounded-2xl border-2 bg-panel p-3 text-left disabled:opacity-60 sm:flex-col sm:p-5 sm:text-center"
              style={{ borderColor: `color-mix(in srgb, ${color} 60%, transparent)`, boxShadow: `0 12px 32px -14px ${color}` }}
            >
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl sm:h-14 sm:w-14"
                style={{ color, background: `color-mix(in srgb, ${color} 18%, transparent)` }}
              >
                <Icon className="h-6 w-6 sm:h-7 sm:w-7" aria-hidden />
              </span>
              <span>
                <b className="block font-display text-base font-extrabold">{name}</b>
                <span className="block text-xs leading-snug text-common">{text}</span>
              </span>
            </motion.button>
          );
        })}
      </div>
    </motion.div>
  );
}
