import { wrapped } from "./bandMotion.ts";
import type { Scroll } from "./bandMotion.ts";
import type { Band } from "./startBands.ts";

const MOST_COPIES = 12;

export function createStaticBand(view: HTMLElement): Band | null {
  const track = view.querySelector<HTMLElement>(".marquee__track");
  const group = track?.querySelector<HTMLElement>(".marquee__group");
  if (!track || !group) return null;
  const copies: Node[] = [];
  const isShort = () => track.scrollWidth < window.innerWidth * 2.2 + group.offsetWidth;
  for (let i = 0; isShort() && i < MOST_COPIES; i += 1) {
    const copy = group.cloneNode(true);
    copies.push(copy);
    track.append(copy);
  }
  const direction = Number(view.dataset["dir"] || -1);
  const speed = Number(view.dataset["speed"] || 50);
  let width = group.offsetWidth;
  let drift = 0;
  return {
    view,
    track,
    measure: () => (width = group.offsetWidth),
    move: (seconds: number, scroll: Scroll) => {
      drift += direction * speed * 0.35 * seconds;
      return wrapped(drift + direction * scroll.eased * 0.6, width);
    },
    restore: () => {
      for (const copy of copies) track.removeChild(copy);
      track.style.transform = "";
    },
  };
}
