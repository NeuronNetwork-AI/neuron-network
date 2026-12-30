const SPARE_PIXELS = 4;
const SCROLLING_OVERFLOW = /auto|scroll/;

export function isWiderThanBox(box: HTMLElement): boolean {
  return box.scrollWidth > box.clientWidth + SPARE_PIXELS;
}

export function scrollsSideways(box: HTMLElement): boolean {
  return isWiderThanBox(box) && SCROLLING_OVERFLOW.test(getComputedStyle(box).overflowX);
}
