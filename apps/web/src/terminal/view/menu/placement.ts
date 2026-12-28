export type Box = {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
};

export type Room = {
  readonly width: number;
  readonly height: number;
  readonly menuWidth: number;
  readonly menuHeight: number;
  readonly isPhone: boolean;
};

const GAP = 8;

export function placeUnder(anchor: Box, room: Room) {
  const { width, height, menuWidth, menuHeight } = room;
  const beside = Math.max(GAP, Math.min(anchor.left, width - menuWidth - GAP));
  const left = `${room.isPhone ? (width - menuWidth) / 2 : beside}px`;
  const side = room.isPhone ? "center" : "left";
  const fitsBelow = anchor.bottom + GAP + menuHeight <= height - GAP;
  if (fitsBelow || anchor.top < menuHeight + 16) {
    return {
      left,
      top: `${anchor.bottom + GAP}px`,
      bottom: "auto",
      transformOrigin: `${side} top`,
    };
  }
  return {
    left,
    top: "auto",
    bottom: `${height - anchor.top + GAP}px`,
    transformOrigin: `${side} bottom`,
  };
}
