import type { Framing } from "./camera.ts";
import { hintText, landingGone, MATH_STEP, stepLook, stepOn, stepsShown } from "./words.ts";
import type { ZoomParts, Words } from "./zoomParts.ts";

export function showSteps({ steps, ticks }: Words, level: number): number[] {
  const current = stepOn(level);
  ticks.forEach((tick, i) => tick.classList.toggle("is-on", i <= current));
  return steps.map((element, i) => {
    const { visibility, shift } = stepLook(i, level);
    element.style.opacity = visibility.toFixed(3);
    element.style.transform = `translateY(${shift.toFixed(1)}px)`;
    element.style.visibility = visibility < 0.005 ? "hidden" : "visible";
    element.classList.toggle("is-on", i === current);
    return visibility;
  });
}

export function showMath({ math, canvas }: ZoomParts, level: number, framing: Framing): void {
  const isOn = stepOn(level) === MATH_STEP;
  math.classList.toggle("is-on", isOn);
  if (isOn) {
    const width = canvas.clientWidth * framing.widthShare;
    const height = canvas.clientHeight * framing.heightShare;
    const gridW = width / height < 1.5 ? 0.58 * width : 0.58 * height * 1.5;
    math.style.setProperty("--gw", `${gridW}px`);
    math.style.setProperty("--gh", `${gridW / 1.5}px`);
  }
  math.style.left = `${(1 - framing.widthShare) * 100}%`;
  math.style.top = `${(1 - framing.heightShare) * 100}%`;
}

function showLanding({ hero }: Words, scrolled: number): void {
  if (!hero) return;
  const gone = landingGone(scrolled);
  hero.style.opacity = String(1 - gone);
  hero.style.transform = `translateY(${(-24 * gone).toFixed(1)}px)`;
  hero.style.visibility = gone >= 1 ? "hidden" : "";
}

function showStepList({ stepList }: Words, scrolled: number): void {
  if (!stepList) return;
  const shown = stepsShown(scrolled);
  stepList.style.opacity = String(shown);
  stepList.style.transform = `translateY(${(20 * (1 - shown)).toFixed(1)}px)`;
  stepList.style.visibility = shown <= 0 ? "hidden" : "visible";
}

type Page = {
  readonly scrolled: number;
  readonly level: number;
  readonly isWide: boolean;
};

export function showPage(section: HTMLElement, words: Words, { scrolled, level, isWide }: Page) {
  showLanding(words, scrolled);
  showStepList(words, scrolled);
  if (words.hint) words.hint.textContent = hintText(level, isWide);
  section.classList.toggle("is-wide", isWide);
}
