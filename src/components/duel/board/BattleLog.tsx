"use client";

import { CornerDownRight, Flag, Flame, HeartPulse, Layers, Trophy, Undo2, Users, VenetianMask } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";
import { other, type GameState, type LogEntry, type Side } from "@/lib/duel/engine";
import type { ReactNode } from "react";
import { ABILITY_ICON, ROW_ICON, TACTIC_ICON, TACTIC_TINT } from "../DuelCardChip";
import type { Ability } from "@/lib/duel/cards";

// One move and what it set off: the card played (or a pass, or a round's end),
// then the abilities it triggered, nested under it.
export type LogGroup = { id: number; head: LogEntry; subs: LogEntry[] };

// a gathered or revived card is already named by its Gather / Healer line,
// unless it's an Infiltrator crossing over (that deserves its own line)
const hidden = (e: LogEntry) => e.kind === "play" && !!e.via && !e.spy;
const starts = (e: LogEntry) => e.kind === "pass" || e.kind === "round" || (e.kind === "play" && !e.via);

export function groupLog(log: LogEntry[]): LogGroup[] {
  const groups: LogGroup[] = [];
  log.forEach((e, i) => {
    if (hidden(e)) return;
    const last = groups.at(-1);
    if (starts(e) || !last) groups.push({ id: i, head: e, subs: [] });
    else last.subs.push(e);
  });
  return groups;
}

// A line set off by a card's ability names that card: "Iruka's Gather calls …"
// (a Burn tactic's hits have no source card and read as a plain line).
type Sourced = [key: "log.muster" | "log.revive" | "log.destroyBy", values: Record<string, string>, ability: Ability];
function sourceOf(e: LogEntry): Sourced | null {
  if (e.kind === "muster") return ["log.muster", { by: e.by, cards: e.cards.join(", ") }, "muster"];
  if (e.kind === "revive") return ["log.revive", { by: e.by, card: e.card }, "medic"];
  if (e.kind === "destroy" && e.by) return ["log.destroyBy", { by: e.by, cards: e.cards.join(", ") }, "scorch"];
  return null;
}

// The same line with the source card in bold and its ability's icon (for the side log).
export function useSayRich() {
  const t = useTranslations("duel");
  return ([key, values, ability]: Sourced): ReactNode => {
    const Icon = ABILITY_ICON[ability];
    return t.rich(key, {
      ...values,
      b: (c) => <b className="font-semibold text-white">{c}</b>,
      ab: (c) => (
        <span className="inline-flex items-baseline gap-0.5 font-semibold text-cta">
          <Icon className="h-3 w-3 self-center" aria-hidden />
          {c}
        </span>
      ),
    });
  };
}

// turns a log entry into a sentence (players by name, so every language conjugates fine)
export function useSay(names: string[], side: Side) {
  const t = useTranslations("duel");
  const who = (s: Side) => names[s];
  return (e: LogEntry): string => {
    const source = sourceOf(e);
    if (source) return t.markup(source[0], { ...source[1], b: (c) => c, ab: (c) => c });
    switch (e.kind) {
      case "play":
        if (e.spy) return t(e.via ? "log.spyJoins" : "log.spy", { who: who(e.side), foe: who(other(e.side)), card: e.card });
        return t("log.play", { who: who(e.side), card: e.tactic ? t(`tactic.${e.tactic}.name`) : e.card });
      case "pass":
        return t("log.pass", { who: who(e.side) });
      case "destroy":
        return e.cards.length ? t("log.destroy", { cards: e.cards.join(", ") }) : t("log.destroyNone");
      case "revive":
      case "muster":
        return ""; // named lines, handled above
      case "draw":
        return t("log.draw", { who: who(e.side), n: e.count });
      case "decoy":
        return t("log.decoy", { who: who(e.side), card: e.card });
      case "round":
        return t("log.round", { n: e.round, a: e.scores[side], b: e.scores[other(side)] });
    }
  };
}

// one line for a whole move (the phone board shows only the latest)
export function useSayGroup(names: string[], side: Side) {
  const say = useSay(names, side);
  return (g: LogGroup) => [g.head, ...g.subs].map(say).join(" · ");
}

function Icon({ e, cls = "h-3.5 w-3.5" }: { e: LogEntry; cls?: string }) {
  switch (e.kind) {
    case "play": {
      if (e.spy) return <VenetianMask className={cls} aria-hidden />;
      if (e.tactic) {
        const I = TACTIC_ICON[e.tactic];
        return <I className={cls} style={{ color: TACTIC_TINT[e.tactic] }} aria-hidden />;
      }
      const I = ROW_ICON[e.row ?? 0];
      return <I className={cls} aria-hidden />;
    }
    case "pass":
      return <Flag className={cls} aria-hidden />;
    case "destroy":
      return <Flame className={`${cls} text-[#ff6b3d]`} aria-hidden />;
    case "revive":
      return <HeartPulse className={`${cls} text-uncommon`} aria-hidden />;
    case "muster":
      return <Users className={`${cls} text-cta`} aria-hidden />;
    case "draw":
      return <Layers className={cls} aria-hidden />;
    case "decoy":
      return <Undo2 className={cls} style={{ color: TACTIC_TINT.decoy }} aria-hidden />;
    case "round":
      return <Trophy className={`${cls} text-legendary`} aria-hidden />;
  }
}

const MAX = 7;

export function BattleLog({ state, side }: { state: GameState; side: Side }) {
  const t = useTranslations("duel");
  const say = useSay(
    state.players.map((p) => p.name),
    side,
  );
  const sayRich = useSayRich();
  const groups = groupLog(state.log).slice(-MAX).reverse();

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/10 bg-panel/95 p-3">
      <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.2em] text-common">{t("lastMoves")}</p>
      <ol className="relative flex min-h-0 flex-col gap-1.5 overflow-hidden before:absolute before:bottom-1 before:left-[11px] before:top-1 before:w-px before:bg-white/10">
        <AnimatePresence initial={false}>
          {groups.map(({ id, head, subs }, i) => {
            const mine = "side" in head ? head.side === side : null;
            const tone = mine === null ? "var(--color-legendary)" : mine ? "var(--color-cta)" : "var(--color-accent)";
            return (
              <motion.li
                key={id}
                layout
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: i === 0 ? 1 : 0.65, x: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
                className={`relative text-xs ${head.kind === "round" ? "rounded-lg bg-legendary/10 py-1" : ""}`}
              >
                <div className="flex items-start gap-2">
                  <span
                    className="relative z-10 flex h-[23px] w-[23px] shrink-0 items-center justify-center rounded-full border bg-bg"
                    style={{ borderColor: tone, color: tone }}
                  >
                    <Icon e={head} />
                  </span>
                  <span className="pt-1 leading-snug">{say(head)}</span>
                </div>
                {/* what the move set off */}
                {subs.length > 0 && (
                  <ul className="ml-[31px] mt-0.5 flex flex-col gap-0.5">
                    {subs.map((e, j) => (
                      <motion.li
                        key={j}
                        initial={{ opacity: 0, x: -6 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.15 + j * 0.12 }}
                        className="flex items-start gap-1 text-[11px] leading-snug text-common"
                      >
                        <CornerDownRight className="mt-0.5 h-3 w-3 shrink-0 opacity-50" aria-hidden />
                        {sourceOf(e) ? (
                          <span>{sayRich(sourceOf(e)!)}</span>
                        ) : (
                          <>
                            <Icon e={e} cls="mt-0.5 h-3 w-3 shrink-0" />
                            <span>{say(e)}</span>
                          </>
                        )}
                      </motion.li>
                    ))}
                  </ul>
                )}
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ol>
    </div>
  );
}
