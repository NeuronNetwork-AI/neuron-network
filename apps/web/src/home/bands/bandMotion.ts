export type Scroll = { eased: number; last: number; speed: number };

export function followScroll(scroll: Scroll, position: number, seconds: number): void {
  scroll.eased += (position - scroll.eased) * (1 - Math.exp(-seconds * 9));
  const moved = position - scroll.last;
  scroll.last = position;
  scroll.speed += (moved / seconds - scroll.speed) * (1 - Math.exp(-seconds * 6));
}

export function wrapped(travel: number, width: number): number {
  return (((travel % width) + width) % width) - width;
}

export function hurried(multiple: number, scrollSpeed: number, seconds: number): number {
  const target = 1 + Math.min(4, Math.abs(scrollSpeed) / 320);
  return multiple + (target - multiple) * (1 - Math.exp(-seconds * 2.4));
}
