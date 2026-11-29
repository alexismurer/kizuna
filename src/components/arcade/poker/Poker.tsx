"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { ArrowDownWideNarrow, CalendarDays, Ghost, Heart, Layers, Shuffle, Sparkles, Sun, Swords, Zap, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useFormatter, useTranslations } from "next-intl";
import { COLOR as RARITY_COLOR } from "@/components/card/rarityColor";
import { Link, useRouter } from "@/i18n/navigation";
import { pokerAct, pokerPick, pokerStart, type FinishResult, type PokerHelp, type PokerMode } from "@/lib/actions/arcade";
import { evaluate, TUNE, type PkCard, type PkView } from "@/lib/arcade/poker/engine";
import { PERKS, type PerkId } from "@/lib/arcade/poker/perks";
import type { Genre } from "@/lib/arcade/server";
import { arcadeSfx } from "@/lib/arcade/sfx";
import { usePrefs } from "@/lib/fx/prefs";
import { LETTER } from "../ArcadeCard";
import { GameShell } from "../GameShell";
import { ResultScreen } from "../ResultScreen";
import { StartScreen } from "../StartScreen";
import { Coach, coachDone, setCoachDone } from "./Coach";
import { ComboLadder } from "./ComboLadder";
import { PerkPick, perkLook, usePerkCopy } from "./PerkPick";
import { TargetBar } from "./TargetBar";

export const SEAL: Record<Genre, { icon: LucideIcon; color: string }> = {
  battle: { icon: Swords, color: "#ff5a4f" },
  fantasy: { icon: Sparkles, color: "#b26bff" },
  romance: { icon: Heart, color: "#ff5fa8" },
  slice_of_life: { icon: Sun, color: "#ffc93c" },
  thrills: { icon: Ghost, color: "#3ccf7a" },
  scifi_sport: { icon: Zap, color: "#38d5ff" },
};

const COLORS = { daily: "var(--color-accent)", practice: "var(--color-rare)" };

// below Tailwind's `sm`: the combo ladder becomes a strip over the board
const NARROW = "(max-width: 639.98px)";
const hasMq = () => typeof window !== "undefined" && typeof window.matchMedia === "function";
const onNarrow = (cb: () => void) => {
  if (!hasMq()) return () => {};
  const mq = window.matchMedia(NARROW);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
const isNarrow = () => hasMq() && window.matchMedia(NARROW).matches;

// fixed spark directions for the round-cleared burst
const SPARKS = Array.from({ length: 14 }, (_, i) => {
  const a = (i / 14) * Math.PI * 2;
  const d = 90 + ((i * 37) % 70);
  return { x: Math.cos(a) * d, y: Math.sin(a) * d, size: 4 + (i % 3) * 2 };
});

type Exit = "play" | "discard" | "round";

// Card poker in 3 rounds: Daily hand (the same deck for everyone, once a day) or Kizuna Hand (practice).
export function Poker({ mode, best, tickets }: { mode: PokerMode; best: number | null; tickets: number | null }) {
  const t = useTranslations("arcade");
  const tp = useTranslations("arcade.poker");
  const tg = useTranslations(mode === "daily" ? "arcade.dailyHand" : "arcade.kizunaHand");
  const format = useFormatter();
  const [prefs] = usePrefs();
  const calm = (useReducedMotion() ?? false) || !prefs.animations;
  const compact = useSyncExternalStore(onNarrow, isNarrow, () => false);
  const router = useRouter();
  const perkCopy = usePerkCopy();
  const color = COLORS[mode];
  const Icon = mode === "daily" ? CalendarDays : Shuffle;
  const [run, setRun] = useState<string | null>(null);
  const [view, setView] = useState<PkView | null>(null);
  const [help, setHelp] = useState<PokerHelp>([]);
  const [helpOn, setHelpOn] = useState(true);
  const [done, setDone] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [sort, setSort] = useState<"none" | "series" | "rarity">("none");
  const [result, setResult] = useState<FinishResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [ticketsNow, setTicketsNow] = useState(tickets);
  const [coach, setCoach] = useState<0 | 1 | 2 | null>(null);
  const [cleared, setCleared] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [exit, setExit] = useState<Exit>("play");
  const [perkOpen, setPerkOpen] = useState<PerkId | null>(null);
  const timers = useRef<number[]>([]);
  const board = useRef<HTMLDivElement>(null);
  // bumped when a run or a round starts: on mobile the board scrolls up so both card rows clear the action bar
  const [dealt, setDealt] = useState(0);

  useEffect(() => {
    if (dealt && compact) board.current?.scrollIntoView?.({ behavior: calm ? "auto" : "smooth", block: "start" });
  }, [dealt, compact, calm]);

  useEffect(() => () => timers.current.forEach((id) => window.clearTimeout(id)), []);
  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };

  const fail = (e: string) => setError(t.has(`errors.${e}`) ? t(`errors.${e}`) : t("errors.generic"));

  const play = () =>
    start(async () => {
      setError(null);
      const r = await pokerStart(mode);
      if (!r.ok) return fail(r.error);
      timers.current.forEach((id) => window.clearTimeout(id));
      timers.current = [];
      setRun(r.data.run);
      setView(r.data.view);
      setHelp(r.data.help);
      setDone(!!r.data.dailyDone);
      setPicked([]);
      setResult(null);
      setCleared(false);
      setShaking(false);
      setDealt((n) => n + 1);
      setCoach(mode === "practice" && !r.data.view.over && !r.data.view.offer && !coachDone() ? 0 : null);
      arcadeSfx("deal", prefs.sound);
    });

  const endCoach = () => {
    setCoachDone(true);
    setCoach(null);
  };

  const act = (a: "play" | "discard") =>
    start(async () => {
      if (!run || !view || picked.length === 0) return;
      setError(null);
      const r = await pokerAct(mode, run, a, [...picked].sort((x, y) => x - y));
      if (!r.ok) return fail(r.error);
      const v = r.data.view;
      setExit(a);
      setView(v);
      setHelp(r.data.help);
      setPicked([]);
      const clearedNow = v.cleared > view.cleared;
      arcadeSfx(clearedNow ? "win" : a === "play" ? "right" : "deal", prefs.sound);
      if (clearedNow) {
        setCleared(true);
        later(() => setCleared(false), calm ? 700 : 1500);
      }
      if (a === "play" && coach === 1) setCoach(2);
      const res = r.data.result;
      if (res) {
        setCoach(null);
        setTicketsNow(res.tickets);
        if (!clearedNow) {
          setShaking(true);
          arcadeSfx("lose", prefs.sound);
          later(() => setShaking(false), 500);
        }
        later(() => setResult(res), calm ? 0 : clearedNow ? 1500 : 900);
      }
    });

  const pick = (i: number) =>
    start(async () => {
      if (!run) return;
      setError(null);
      const r = await pokerPick(mode, run, i);
      if (!r.ok) return fail(r.error);
      setExit("round");
      setDealt((n) => n + 1);
      setView(r.data.view);
      setHelp(r.data.help);
      setPicked([]);
      arcadeSfx("deal", prefs.sound);
      const res = r.data.result;
      if (res) {
        setCoach(null);
        setTicketsNow(res.tickets);
        later(() => setResult(res), calm ? 0 : 900);
      }
    });

  const replayCoach = () => {
    setCoachDone(false);
    if (mode === "practice" && view && !view.over && !view.offer) setCoach(0);
  };

  // the order cards are shown in (the server keeps its own: picks are sent as its indexes)
  const order = useMemo(() => {
    if (!view) return [];
    const idx = view.hand.map((_, i) => i);
    if (sort === "series") {
      const count = (s: number) => view.hand.filter((c) => c.seriesId === s).length;
      return idx.sort((a, b) => count(view.hand[b].seriesId) - count(view.hand[a].seriesId) || view.hand[a].seriesId - view.hand[b].seriesId);
    }
    if (sort === "rarity") return idx.sort((a, b) => LETTER_ORDER.indexOf(view.hand[a].rarity) - LETTER_ORDER.indexOf(view.hand[b].rarity));
    return idx;
  }, [view, sort]);

  // the first two cards of a series, for the coach's first step
  const pair = useMemo(() => {
    if (!view) return [];
    for (const c of view.hand) {
      const idx = view.hand.flatMap((d, i) => (d.seriesId === c.seriesId ? [i] : []));
      if (idx.length >= 2) return idx.slice(0, 2);
    }
    return [];
  }, [view]);

  const perks = view?.perks ?? [];
  const openPerk = perks.find((p) => p.id === perkOpen);
  const preview = view && picked.length > 0 ? evaluate(picked.map((i) => view.hand[i]), perks) : null;
  const toggle = (i: number) => {
    const next = picked.includes(i) ? picked.filter((x) => x !== i) : picked.length < 5 ? [...picked, i] : picked;
    setPicked(next);
    if (coach === 0 && pair.length === 2 && pair.every((p) => next.includes(p))) setCoach(1);
  };
  const locked = pending || !view || view.over || !!view.offer;

  const stats = [
    { label: t("score"), value: view ? format.number(view.score) : 0 },
    { label: tp("hands"), value: view?.handsLeft ?? TUNE.plays },
    { label: tp("discards"), value: view?.discardsLeft ?? TUNE.swaps },
  ];

  const rounds = view ? [...new Set(view.played.map((p) => p.round))] : [];

  const actions = view && (
    <div className="flex w-full gap-2 sm:ml-auto sm:w-auto">
      <button
        type="button"
        disabled={locked || picked.length === 0 || view.discardsLeft === 0 || view.deckLeft === 0}
        onClick={() => act("discard")}
        className="h-12 flex-1 rounded-full border border-white/20 font-bold disabled:opacity-40 sm:w-32 sm:flex-none"
      >
        {tp("discard")}
      </button>
      <div className="relative flex-1 sm:w-40 sm:flex-none">
        <motion.button
          type="button"
          disabled={locked || picked.length === 0}
          onClick={() => act("play")}
          whileTap={{ scale: 0.95 }}
          className={`h-12 w-full rounded-full font-extrabold text-white disabled:opacity-40 ${coach === 1 ? "ring-2 ring-legendary ring-offset-2 ring-offset-panel" : ""}`}
          style={{ background: color }}
        >
          {tp("play")}
        </motion.button>
        {coach === 1 && <Coach step={1} onNext={() => setCoach(2)} onSkip={endCoach} />}
      </div>
    </div>
  );

  return (
    <GameShell
      game={mode === "daily" ? "daily-hand" : "kizuna-hand"}
      icon={Icon}
      color={color}
      title={tg("name")}
      tickets={ticketsNow}
      stats={stats}
      rules={<Rules onReplay={replayCoach} />}
      rankToday={mode === "daily"}
    >
      {error && (
        <p role="alert" className="absolute inset-x-0 top-3 z-40 mx-auto w-fit rounded-full bg-accent/20 px-4 py-1.5 text-sm text-accent">
          {error}
        </p>
      )}
      {!view && <StartScreen icon={Icon} color={color} title={tg("name")} pitch={tg("pitch", { rounds: TUNE.rounds })} chips={[tg("chip"), ...(best !== null ? [`${t("best")} ${format.number(best)}`] : [])]} busy={pending} onPlay={play} />}

      {view && done && (
        <div className="flex min-h-[34rem] flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-common">{tg("already")}</p>
          <p className="font-display text-6xl font-extrabold text-legendary">{format.number(view.score)}</p>
          <p className="text-xs text-common">{tg("comeBack")}</p>
          <Link href="/play/kizuna-hand" className="mt-2 rounded-full px-6 py-3 font-display font-extrabold text-white" style={{ background: "var(--color-rare)" }}>
            {tg("practice")}
          </Link>
        </div>
      )}

      {view && !done && result && view.over && (
        <ResultScreen
          icon={Icon}
          color={color}
          score={view.score}
          result={result}
          share={tg("share", { score: view.score })}
          onAgain={mode === "daily" ? () => router.push("/play/kizuna-hand") : play}
          againLabel={mode === "daily" ? tg("practice") : undefined}
          extra={
            <div className="flex flex-col items-center gap-2">
              <p className="text-sm font-bold">{tp("roundsCleared", { n: view.cleared, total: view.rounds })}</p>
              {rounds.map((r) => (
                <div key={r} className="flex flex-col items-center gap-1">
                  <span className="text-xs text-common">{tp("round", { n: r })}</span>
                  <ul className="flex flex-wrap justify-center gap-1.5">
                    {view.played
                      .filter((p) => p.round === r)
                      .map((p, i) => (
                        <li key={i} className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-bold">
                          {tp(`hand.${p.hand}`)} <span className="text-legendary">+{format.number(p.score)}</span>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          }
        />
      )}

      {view && !done && !(result && view.over) && (
        <motion.div
          ref={board}
          className="flex scroll-mt-2 flex-col gap-2 p-3 sm:min-h-[34rem] sm:flex-row sm:gap-5 sm:p-5"
          animate={shaking && !calm ? { x: [0, -12, 10, -7, 4, 0] } : { x: 0 }}
          transition={{ duration: 0.45 }}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-2 sm:gap-3">
            {compact && <ComboLadder active={preview?.hand ?? null} perks={perks} compact />}

            <div className={`relative rounded-2xl ${coach === 2 ? "z-30 ring-2 ring-legendary ring-offset-4 ring-offset-panel" : ""}`}>
              <TargetBar round={view.round} rounds={view.rounds} roundScore={view.roundScore} target={view.target} deckLeft={view.deckLeft} />
              {coach === 2 && <Coach step={2} onNext={endCoach} onSkip={endCoach} />}
            </div>

            {perks.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <ul className="flex flex-wrap gap-1.5">
                  {perks.map((p) => {
                    const { icon: PIcon, color: pc } = perkLook(p);
                    const c = perkCopy(p);
                    return (
                      <motion.li key={p.id} initial={calm ? false : { scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
                        <button
                          type="button"
                          title={c.text}
                          aria-expanded={perkOpen === p.id}
                          onClick={() => setPerkOpen(perkOpen === p.id ? null : p.id)}
                          className="flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-bold"
                          style={{ color: pc, borderColor: `color-mix(in srgb, ${pc} ${perkOpen === p.id ? 90 : 50}%, transparent)`, background: `color-mix(in srgb, ${pc} 12%, transparent)` }}
                        >
                          <PIcon className="h-3.5 w-3.5" aria-hidden />
                          <span className="text-white">{c.name}</span>
                        </button>
                      </motion.li>
                    );
                  })}
                </ul>
                <AnimatePresence initial={false}>
                  {openPerk && (
                    <motion.p
                      key={openPerk.id}
                      initial={calm ? false : { opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="w-fit rounded-lg bg-black/40 px-2.5 py-1 text-xs text-common"
                    >
                      {perkCopy(openPerk).text}
                    </motion.p>
                  )}
                </AnimatePresence>
              </div>
            )}

            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 text-center sm:gap-2">
              {preview ? (
                <>
                  <p className="flex flex-wrap items-center justify-center gap-2 font-mono text-lg font-bold">
                    <span className="rounded-md bg-rare/20 px-2 text-rare">{tp("combo", { n: format.number(preview.points) })}</span>+
                    <span className="rounded-md bg-accent/20 px-2 text-accent">{tp("bonus", { n: format.number(preview.bonus) })}</span>
                    {preview.score !== preview.points + preview.bonus && <span className="rounded-md bg-epic/20 px-2 text-epic">×{PERKS.genre_boost.value}</span>}
                    <motion.span key={preview.score} initial={calm ? false : { scale: 1.3 }} animate={{ scale: 1 }} className="text-legendary">
                      = {format.number(preview.score)}
                    </motion.span>
                  </p>
                  {preview.scoring.length < picked.length && <p className="text-xs text-common">{tp("notCounting")}</p>}
                </>
              ) : (
                // on mobile the hint goes once the player has played, to keep both card rows on screen
                !(compact && view.played.length > 0) && <p className="max-w-sm text-xs text-common sm:text-sm">{tp("hint")}</p>
              )}
              {mode === "practice" && helpOn && help.length > 0 && (
                <div className="flex w-full items-center gap-2 overflow-x-auto whitespace-nowrap [scrollbar-width:none] sm:mt-2 sm:flex-wrap sm:justify-center sm:overflow-visible">
                  <span className="shrink-0 text-xs text-common sm:w-full">{tp("bestHands")}</span>
                  {help.map((h) => (
                    <button key={h.hand} type="button" onClick={() => setPicked(h.idx)} className="shrink-0 rounded-full border border-white/15 px-3 py-1 text-xs font-bold hover:border-white/40">
                      {tp(`hand.${h.hand}`)} <span className="text-legendary">{h.score}</span>
                    </button>
                  ))}
                </div>
              )}
              {view.played.some((p) => p.round === view.round) && (
                <p className="mt-1 text-xs text-common">
                  {view.played
                    .filter((p) => p.round === view.round)
                    .map((p) => `${tp(`hand.${p.hand}`)} +${p.score}`)
                    .join(" · ")}
                </p>
              )}
            </div>

            <div className="relative">{coach === 0 && <Coach step={0} onNext={() => setCoach(1)} onSkip={endCoach} />}</div>
            <div className={`relative grid gap-2 ${view.hand.length > 8 ? "grid-cols-5 lg:grid-cols-9" : "grid-cols-4 lg:grid-cols-8"}`}>
              <AnimatePresence custom={exit} mode="popLayout">
                {order.map((i) => (
                  <Card
                    key={view.hand[i].id}
                    card={view.hand[i]}
                    picked={picked.includes(i)}
                    idle={!!preview && picked.includes(i) && !preview.scoring.includes(view.hand[i])}
                    hint={coach === 0 && pair.includes(i)}
                    same={view.hand.filter((c) => c.seriesId === view.hand[i].seriesId).length}
                    calm={calm}
                    onClick={() => toggle(i)}
                  />
                ))}
              </AnimatePresence>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-common">{tp("sort")}</span>
              <button type="button" onClick={() => setSort(sort === "series" ? "none" : "series")} aria-pressed={sort === "series"} className={chip(sort === "series")}>
                <Layers className="h-3.5 w-3.5" aria-hidden /> {tp("bySeries")}
              </button>
              <button type="button" onClick={() => setSort(sort === "rarity" ? "none" : "rarity")} aria-pressed={sort === "rarity"} className={chip(sort === "rarity")}>
                <ArrowDownWideNarrow className="h-3.5 w-3.5" aria-hidden /> {tp("byRarity")}
              </button>
              {mode === "practice" && (
                <button type="button" onClick={() => setHelpOn(!helpOn)} aria-pressed={helpOn} className={chip(helpOn)}>
                  {tp(helpOn ? "helpOn" : "helpOff")}
                </button>
              )}
              {!compact && actions}
            </div>
            {/* room for the fixed action bar on mobile */}
            {compact && <div className="h-14 shrink-0" aria-hidden />}
          </div>

          {!compact && (
            <div className="w-60 shrink-0 lg:w-64">
              <ComboLadder active={preview?.hand ?? null} perks={perks} compact={false} />
            </div>
          )}
        </motion.div>
      )}

      {/* mobile: Swap / Play stay in thumb reach, above the app's bottom nav */}
      {compact && view && !done && !(result && view.over) && !view.offer && (
        <div className="fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 px-3">
          <div className="mx-auto max-w-md rounded-full border border-white/10 bg-panel/90 p-1.5 shadow-[0_10px_30px_rgb(0_0_0/0.5)] backdrop-blur">{actions}</div>
        </div>
      )}

      {/* a cleared round: a burst and a banner, then the perk cards */}
      <AnimatePresence>
        {view && cleared && (
          <motion.div key="cleared" className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center" exit={{ opacity: 0 }}>
            {!calm && (
              <>
                <motion.div
                  className="absolute inset-0"
                  style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--color-legendary) 60%, white), transparent 65%)" }}
                  initial={{ opacity: 0.8 }}
                  animate={{ opacity: 0 }}
                  transition={{ duration: 0.8 }}
                />
                {SPARKS.map((s, i) => (
                  <motion.span
                    key={i}
                    className="absolute rounded-full bg-legendary"
                    style={{ width: s.size, height: s.size }}
                    initial={{ x: 0, y: 0, opacity: 1 }}
                    animate={{ x: s.x, y: s.y, opacity: 0 }}
                    transition={{ duration: 0.9, ease: "easeOut" }}
                  />
                ))}
              </>
            )}
            <motion.p
              className="rounded-full border-2 border-legendary bg-black/80 px-6 py-2.5 font-display text-2xl font-extrabold text-white"
              style={{ boxShadow: "0 0 34px var(--color-legendary)" }}
              initial={{ scale: 0.5, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ type: "spring", stiffness: 420, damping: 20 }}
            >
              {tp("roundCleared")}
            </motion.p>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>{view && !done && view.offer && !view.over && !cleared && <PerkPick key="perks" offer={view.offer} onPick={pick} busy={pending} />}</AnimatePresence>
    </GameShell>
  );
}

const LETTER_ORDER = ["common", "uncommon", "rare", "epic", "legendary", "mythic"];
const chip = (on: boolean) =>
  `flex h-8 items-center gap-1 rounded-full border px-3 text-xs font-semibold ${on ? "border-white/50 bg-white/10 text-white" : "border-white/15 text-common hover:border-white/40"}`;

function Rules({ onReplay }: { onReplay: () => void }) {
  const tp = useTranslations("arcade.poker");
  return (
    <>
      <p>{tp("rules.goal", { rounds: TUNE.rounds, plays: TUNE.plays })}</p>
      <p>{tp("rules.match")}</p>
      <p>{tp("rules.swap", { swaps: TUNE.swaps })}</p>
      <p>{tp("rules.bonus")}</p>
      <p>{tp("rules.perk")}</p>
      <button type="button" onClick={onReplay} className="w-fit rounded-full border border-white/20 px-4 py-1.5 text-xs font-bold text-white hover:border-white/50">
        {tp("coachAgain")}
      </button>
    </>
  );
}

// played cards fly up, swapped ones drop, a finished round's hand fades
const CARD_EXIT = {
  out: (e: Exit) => (e === "play" ? { y: -140, opacity: 0, scale: 0.85, transition: { duration: 0.4 } } : e === "discard" ? { y: 70, opacity: 0, rotate: 8, transition: { duration: 0.3 } } : { opacity: 0, transition: { duration: 0.2 } }),
};

// `ref` lets AnimatePresence's popLayout lift a leaving card out of the grid
function Card({
  ref,
  card,
  picked,
  idle,
  hint,
  same,
  calm,
  onClick,
}: {
  ref?: React.Ref<HTMLButtonElement>;
  card: PkCard;
  picked: boolean;
  idle: boolean;
  hint: boolean;
  same: number;
  calm: boolean;
  onClick: () => void;
}) {
  const pulse = hint && !calm;
  const tp = useTranslations("arcade.poker");
  const seal = SEAL[card.genre];
  const Seal = seal.icon;
  const color = RARITY_COLOR[card.rarity];
  return (
    <motion.button
      ref={ref}
      type="button"
      onClick={onClick}
      layout={!calm}
      variants={CARD_EXIT}
      initial={calm ? false : { opacity: 0, y: 30, scale: 0.9 }}
      animate={{
        y: picked ? -14 : 0,
        scale: 1,
        opacity: idle ? 0.45 : 1,
        boxShadow: pulse ? ["0 0 0 0px #f5b301aa", "0 0 0 6px #f5b30155", "0 0 0 0px #f5b301aa"] : hint ? "0 0 0 4px #f5b30188" : picked ? `0 10px 30px -8px ${color}` : "0 0 0 0px #0000",
      }}
      exit="out"
      transition={{ type: "spring", stiffness: 500, damping: 30, boxShadow: pulse ? { duration: 1.2, repeat: Infinity } : { duration: 0.2 } }}
      aria-pressed={picked}
      aria-label={`${card.name}, ${card.series}`}
      className="relative flex aspect-[5/7] w-full flex-col overflow-hidden rounded-xl border-2 bg-black text-left"
      style={{ borderColor: picked || hint ? "white" : color }}
    >
      {card.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover object-top" />
      )}
      <span className="relative flex items-start justify-between gap-1 bg-gradient-to-b from-black/80 to-transparent px-1.5 pt-1 pb-3">
        <span className="truncate font-display text-[11px] font-bold text-white">{card.name}</span>
        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-extrabold text-black" style={{ background: color }}>
          {LETTER[card.rarity]}
        </span>
      </span>
      {same > 1 && (
        <span className="absolute right-1 bottom-6 rounded-full bg-legendary px-1.5 text-[10px] font-extrabold text-black" title={tp("sameSeries")}>
          ×{same}
        </span>
      )}
      <span className="relative mt-auto flex items-center gap-1 px-1.5 py-0.5 text-[9px] font-semibold text-white" style={{ background: `color-mix(in srgb, ${seal.color} 70%, black)` }}>
        <Seal className="h-3 w-3 shrink-0" aria-hidden />
        <span className="truncate">{card.series}</span>
      </span>
    </motion.button>
  );
}
