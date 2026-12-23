import type { BandLine, Signals } from "../signals.ts";
import { hurried } from "./bandMotion.ts";
import type { Scroll } from "./bandMotion.ts";
import type { Band } from "./startBands.ts";

const MOST_SEEDS = 40;
const MOST_WAITING = 16;

function lineElement({ tone, name, text }: BandLine): HTMLSpanElement {
  const line = document.createElement("span");
  line.className = `mq-line ${tone} is-new`;
  const speaker = document.createElement("b");
  speaker.textContent = name;
  line.append(speaker, text);
  return line;
}

function fill(track: HTMLElement): void {
  const seeds = [...track.children];
  for (let i = 0; track.scrollWidth < window.innerWidth * 2.2 && i < MOST_SEEDS; i += 1) {
    const seed = seeds[i % seeds.length];
    if (seed) track.append(seed.cloneNode(true));
  }
}

function queueLines(signals: Signals) {
  const waiting: HTMLElement[] = [];
  const unhear = signals.onBandLine((line) => {
    waiting.push(lineElement(line));
    if (waiting.length > MOST_WAITING) waiting.shift();
  });
  return { next: () => waiting.shift(), unhear };
}

function slider(view: HTMLElement, track: HTMLElement, next: () => HTMLElement | undefined) {
  const speed = Number(view.dataset["speed"] || 50);
  let position = 0;
  let multiple = 1;
  return (seconds: number, scroll: Scroll): number => {
    multiple = hurried(multiple, scroll.speed, seconds);
    position -= speed * multiple * seconds;
    const first = track.firstElementChild;
    if (first instanceof HTMLElement && -position >= first.offsetWidth) {
      position += first.offsetWidth;
      const waiting = next();
      first.remove();
      track.append(waiting ?? first);
    }
    return position;
  };
}

export function createLiveBand(view: HTMLElement, signals: Signals): Band | null {
  const track = view.querySelector<HTMLElement>(".marquee__track");
  if (!track) return null;
  const seeds = [...track.children];
  fill(track);
  const lines = queueLines(signals);
  const move = slider(view, track, lines.next);

  return {
    view,
    track,
    measure: () => undefined,
    move,
    restore: () => {
      lines.unhear();
      track.replaceChildren(...seeds);
      track.style.transform = "";
    },
  };
}
