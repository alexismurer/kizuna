"use client";

import { useRef, useState } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { motion } from "motion/react";
import { useFormatter, useTranslations } from "next-intl";

gsap.registerPlugin(useGSAP);

// "Round 2 · 640 / 900" over a bar that fills as the round's score grows.
export function TargetBar({ round, rounds, roundScore, target, deckLeft }: { round: number; rounds: number; roundScore: number; target: number; deckLeft: number }) {
  const tp = useTranslations("arcade.poker");
  const format = useFormatter();
  const [shown, setShown] = useState(roundScore);
  const from = useRef(roundScore);

  // the number counts up after a play, and snaps back when a new round starts
  useGSAP(
    () => {
      const o = { n: from.current };
      from.current = roundScore;
      if (o.n === roundScore) return;
      gsap.to(o, { n: roundScore, duration: roundScore < o.n ? 0 : 0.8, ease: "power2.out", onUpdate: () => setShown(Math.round(o.n)), onComplete: () => setShown(roundScore) });
    },
    { dependencies: [roundScore] },
  );

  const pct = target > 0 ? Math.min(100, (roundScore / target) * 100) : 0;
  const reached = target > 0 && roundScore >= target;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-display text-lg font-extrabold">
          {tp("round", { n: round })} <span className="text-common">·</span> <span className="font-mono text-legendary">{format.number(shown)}</span>
          {target > 0 && <span className="font-mono text-common"> / {format.number(target)}</span>}
        </p>
        <span className="text-xs font-semibold text-common">{tp("deckLeft", { n: deckLeft })}</span>
        <span className="flex gap-1" aria-hidden>
          {Array.from({ length: rounds }, (_, i) => (
            <span key={i} className={`h-2 w-5 rounded-full ${i + 1 < round ? "bg-legendary" : i + 1 === round ? "bg-white/60" : "bg-white/15"}`} />
          ))}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={tp("target", { n: target })}
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={Math.min(roundScore, target)}
        className="relative h-3 overflow-hidden rounded-full bg-white/10"
      >
        <motion.div
          className="h-full rounded-full"
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ type: "spring", stiffness: 90, damping: 18 }}
          style={{
            background: "linear-gradient(90deg, var(--color-rare), var(--color-legendary))",
            boxShadow: reached ? "0 0 16px var(--color-legendary)" : undefined,
          }}
        />
      </div>
    </div>
  );
}
