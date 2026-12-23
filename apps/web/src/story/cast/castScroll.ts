const HIDDEN_WIDTH_PX = 4;
const LEFT_ROOM_PX = 16;
const RIGHT_ROOM_PX = 48;
const BELOW_ROOM_PX = 24;

export type Box = {
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly scrollLeft: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
};

export type Edges = {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
};

export type Scroll = { readonly left: number } | { readonly top: number };

export function hasMoreSideways({ scrollWidth, clientWidth, scrollLeft }: Box): boolean {
  return scrollWidth - clientWidth - scrollLeft > HIDDEN_WIDTH_PX;
}

export function isRow({ scrollWidth, clientWidth }: Box): boolean {
  return scrollWidth > clientWidth + HIDDEN_WIDTH_PX;
}

export function sidewaysTo(box: Edges, card: Edges): Scroll | null {
  if (card.left >= box.left && card.right <= box.right) return null;
  const left =
    card.left < box.left
      ? card.left - box.left - LEFT_ROOM_PX
      : card.right - box.right + RIGHT_ROOM_PX;
  return { left };
}

export function downTo(box: Box, edges: Edges, card: Edges): Scroll | null {
  if (box.scrollHeight <= box.clientHeight + HIDDEN_WIDTH_PX) return null;
  return card.bottom > edges.bottom ? { top: card.bottom - edges.bottom + BELOW_ROOM_PX } : null;
}
