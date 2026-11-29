"use client";

import {
  Castle,
  CloudFog,
  CloudLightning,
  Crosshair,
  Crown,
  Flame,
  HeartPulse,
  Megaphone,
  Snowflake,
  Sparkles,
  Sun,
  Swords,
  Undo2,
  Users,
  VenetianMask,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { COLOR } from "@/components/card/rarityColor";
import type { Ability, DuelCard, Row, Tactic, TacticCard } from "@/lib/duel/cards";

export const ABILITY_ICON: Record<Ability, LucideIcon> = {
  spy: VenetianMask,
  medic: HeartPulse,
  morale: Sparkles,
  muster: Users,
  scorch: Flame,
  horn: Megaphone,
};
export const TACTIC_ICON: Record<Tactic, LucideIcon> = {
  frost: Snowflake,
  fog: CloudFog,
  storm: CloudLightning,
  clear: Sun,
  horn: Megaphone,
  burn: Flame,
  decoy: Undo2,
};
export const TACTIC_TINT: Record<Tactic, string> = {
  frost: "#7dd3fc",
  fog: "#a3a3b8",
  storm: "#818cf8",
  clear: "#ffd23f",
  horn: "#f5b301",
  burn: "#ff6b3d",
  decoy: "#c084fc",
};
export const ROW_ICON: Record<Row, LucideIcon> = { 0: Swords, 1: Crosshair, 2: Castle };

const SIZE = {
  board: "w-[38px] sm:w-[52px] lg:w-[58px]",
  hand: "w-[64px] sm:w-[84px]",
  big: "w-[150px] sm:w-[180px]",
  // sized by the height of their row: a lane on the board, or the hand
  lane: "h-full",
  fan: "h-full",
};
// the height-driven sizes borrow the badges and labels of their fixed-size twins
const LOOK = { board: "board", hand: "hand", big: "big", lane: "board", fan: "hand" } as const;

// One duel card. `strength` is the live value on the board (green above the
// card's base, red below); the hand and the preview show the base.
// a Decoy on the board is a unit for the rules but looks like the tactic card it came from
export const asShown = <C extends DuelCard>(card: C): C | TacticCard =>
  card.kind === "unit" && card.decoy ? { kind: "tactic", uid: card.uid, tactic: "decoy" } : card;

export function DuelCardChip({
  card: given,
  size = "board",
  strength,
  selected = false,
  dim = false,
  onClick,
}: {
  card: DuelCard;
  size?: keyof typeof SIZE;
  strength?: number;
  selected?: boolean;
  dim?: boolean;
  onClick?: () => void;
}) {
  const t = useTranslations("duel");
  const card = asShown(given);
  const Tag = onClick ? "button" : "div";
  const look = LOOK[size];
  const box = `duel-chip relative ${SIZE[size]} aspect-[5/7] shrink-0 overflow-hidden rounded-md transition-[transform,filter,box-shadow] duration-200 ${
    selected ? "-translate-y-2 ring-2 ring-cta" : ""
  } ${dim ? "opacity-40" : ""} ${onClick ? "cursor-pointer hover:-translate-y-1" : ""}`;
  const big = size === "big";

  if (card.kind === "hidden") {
    return (
      <div className={`${box} border border-border bg-[repeating-linear-gradient(45deg,#1c1a23_0_6px,#23202c_6px_12px)]`} aria-hidden />
    );
  }

  if (card.kind === "tactic") {
    const Icon = TACTIC_ICON[card.tactic];
    const tint = TACTIC_TINT[card.tactic];
    return (
      <Tag
        type={onClick ? "button" : undefined}
        onClick={onClick}
        aria-label={t(`tactic.${card.tactic}.name`)}
        aria-pressed={onClick ? selected : undefined}
        className={`${box} flex flex-col items-center justify-center gap-1 border-2 p-1 text-center`}
        style={{ borderColor: tint, background: `radial-gradient(circle at 50% 35%, ${tint}55, #15151b 70%)` }}
      >
        <Icon className={big ? "h-12 w-12" : "h-1/3 w-1/3"} style={{ color: tint }} aria-hidden />
        <span className={`font-display font-bold leading-tight text-white ${big ? "text-base" : "text-[9px] sm:text-[11px]"}`}>
          {t(`tactic.${card.tactic}.name`)}
        </span>
      </Tag>
    );
  }

  const color = COLOR[card.rarity];
  const shown = strength ?? card.base;
  const tone = card.hero ? "duel-hero-badge text-black" : shown === card.base ? "bg-white text-black" : shown > card.base ? "bg-uncommon text-black" : "bg-accent text-white";
  const AbilityIcon = card.ability ? ABILITY_ICON[card.ability] : null;
  const RowIcon = ROW_ICON[card.row];
  const badge = big ? "h-9 w-9 text-lg" : look === "hand" ? "h-6 w-6 text-xs sm:h-7 sm:w-7 sm:text-sm" : "h-4 w-4 text-[9px] sm:h-5 sm:w-5 sm:text-[11px]";
  const icon = big ? "h-7 w-7 p-1" : look === "hand" ? "h-5 w-5 p-0.5 sm:h-6 sm:w-6" : "hidden sm:block h-4 w-4 p-0.5";

  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      aria-label={`${card.name}, ${shown}${card.hero ? `, ${t("hero")}` : ""}`}
      aria-pressed={onClick ? selected : undefined}
      className={`${box} border-2 bg-[#1c1a23] text-left ${card.hero ? "duel-hero" : ""}`}
      style={{ borderColor: color }}
    >
      {card.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      )}
      {card.hero && <span className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#f5b301]/25 to-transparent to-40%" aria-hidden />}
      <span className={`absolute left-0.5 top-0.5 flex items-center justify-center rounded-full font-display font-extrabold shadow ${badge} ${tone}`}>
        {shown}
      </span>
      {card.hero && (
        <span className={`duel-hero-badge absolute right-0.5 top-0.5 flex items-center justify-center rounded-full ${badge}`} aria-hidden>
          <Crown className="h-[65%] w-[65%] fill-[#7a4f00] text-[#7a4f00]" />
        </span>
      )}
      {AbilityIcon && (
        <AbilityIcon className={`absolute bottom-0.5 right-0.5 rounded-full bg-black/70 text-cta ${icon}`} aria-hidden />
      )}
      {look !== "board" && (
        <RowIcon className={`absolute bottom-0.5 left-0.5 rounded-full bg-black/70 text-white ${icon}`} aria-hidden />
      )}
      {look !== "board" && (
        <span
          className={`absolute inset-x-0 ${big ? "top-12 text-sm" : "bottom-6 text-[9px] sm:bottom-7 sm:text-[10px]"} truncate bg-black/60 px-1 text-center font-semibold text-white`}
        >
          {card.name}
        </span>
      )}
    </Tag>
  );
}
