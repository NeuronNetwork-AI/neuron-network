import { useCallback, useEffect, useRef, useState } from "react";
import { useBrowserFact } from "../page/useBrowserFact.ts";
import { useStage } from "../page/stage.ts";
import { rememberEntered } from "./entered.ts";
import { watchForLeaving } from "./leaveGestures.ts";

export type IntroPhase = "waiting" | "entry" | "leaving" | "gone";

type Progress = "not-yet" | "leaving" | "gone";

const LEAVE_MS = 1_000;
const STILL_LEAVE_MS = 600;

const isAskedToEnter = () => document.documentElement.classList.contains("intro-on");

function focusTitle(): void {
  const title = document.getElementById("hero-title");
  if (!title) return;
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
}

function useLeaving(progress: Progress, setProgress: (next: Progress) => void) {
  useEffect(() => {
    if (progress !== "leaving") return undefined;
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const leave = () => {
      document.documentElement.classList.remove("intro-leaving");
      setProgress("gone");
      focusTitle();
    };
    const timer = setTimeout(leave, isStill ? STILL_LEAVE_MS : LEAVE_MS);
    return () => clearTimeout(timer);
  }, [progress, setProgress]);
}

function phaseFrom(wasAsked: boolean | null, progress: Progress): IntroPhase {
  if (wasAsked === null) return "waiting";
  if (!wasAsked) return "gone";
  return progress === "not-yet" ? "entry" : progress;
}

export function useIntro() {
  const { signals } = useStage();
  const [progress, setProgress] = useState<Progress>("not-yet");
  const phase = phaseFrom(useBrowserFact(isAskedToEnter), progress);
  const button = useRef<HTMLButtonElement>(null);
  const hasLeft = useRef(false);

  const enter = useCallback(() => {
    if (hasLeft.current) return;
    hasLeft.current = true;
    rememberEntered();
    window.scrollTo(0, 0);
    document.documentElement.classList.add("intro-leaving");
    document.documentElement.classList.remove("intro-on");
    setProgress("leaving");
    signals.leaveIntro();
  }, [signals]);

  useEffect(() => {
    if (phase !== "entry") return undefined;
    return watchForLeaving(button.current, enter);
  }, [phase, enter]);

  useLeaving(progress, setProgress);
  return { phase, button, enter };
}
