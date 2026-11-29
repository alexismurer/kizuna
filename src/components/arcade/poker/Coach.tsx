"use client";

import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";

export const COACH_KEY = "hand-coach-done";

export function coachDone(): boolean {
  try {
    return window.localStorage.getItem(COACH_KEY) === "1";
  } catch {
    return true;
  }
}

export function setCoachDone(done: boolean) {
  try {
    if (done) window.localStorage.setItem(COACH_KEY, "1");
    else window.localStorage.removeItem(COACH_KEY);
  } catch {
    // storage blocked: the coach just shows again next time
  }
}

const TEXT = ["pair", "play", "target"] as const;

// First-game tips. Place it in a `relative` anchor next to what it points at:
// step 0 sits above it, step 1 above it on the right (a button at the end of a row),
// step 2 below it.
export function Coach({ step, onNext, onSkip }: { step: 0 | 1 | 2; onNext: () => void; onSkip: () => void }) {
  const tc = useTranslations("arcade.poker.coach");
  const below = step === 2;
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={step}
        role="status"
        initial={{ opacity: 0, y: below ? -8 : 8, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{ type: "spring", stiffness: 420, damping: 28 }}
        className={`absolute z-30 ${step === 1 ? "right-0 bottom-full mb-3 w-[min(20rem,calc(100vw-2rem))]" : `inset-x-0 mx-auto w-fit max-w-[min(22rem,calc(100%-1rem))] ${below ? "top-full mt-3" : "bottom-full mb-3"}`}`}
      >
        <div className="relative rounded-2xl border border-legendary/60 bg-panel px-4 py-3 shadow-[0_12px_40px_-10px_var(--color-legendary)]">
          <span
            aria-hidden
            className={`absolute h-3 w-3 rotate-45 border-legendary/60 bg-panel ${step === 1 ? "right-16" : "left-1/2 -translate-x-1/2"} ${below ? "-top-1.5 border-t border-l" : "-bottom-1.5 border-r border-b"}`}
          />
          <p className="text-sm font-semibold text-white">{tc(TEXT[step])}</p>
          <div className="mt-2 flex items-center justify-end gap-2">
            <span className="mr-auto text-[11px] text-common">{step + 1} / 3</span>
            {step < 2 && (
              <button type="button" onClick={onSkip} className="rounded-full px-3 py-1 text-xs font-semibold text-common hover:text-white">
                {tc("skip")}
              </button>
            )}
            <button type="button" onClick={onNext} className="rounded-full bg-legendary px-3 py-1 text-xs font-extrabold text-black">
              {tc(step < 2 ? "next" : "done")}
            </button>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
