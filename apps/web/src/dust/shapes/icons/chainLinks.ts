import type { Vec3 } from "../../math/vec3.ts";
import { atDepth, roundedBox } from "./outline.ts";
import { icon, LINE, posed, SOFT, tube } from "./parts.ts";

const LINKS = 3;
const PITCH = 0.57;
const LEANING = 0.75;
const THICKNESS = 0.04;
const ALONG_THE_DIAGONAL: Vec3 = [0, 0, 0.62];

const LINK = atDepth(roundedBox([0, 0], [0.4, 0.24], 0.24), 0);

const links = Array.from({ length: LINKS }, (_, index) => {
  const isOnItsSide = index % 2 === 1;
  return posed([tube(LINK, THICKNESS, isOnItsSide ? SOFT : LINE)], {
    turn: [0, isOnItsSide ? LEANING : LEANING - Math.PI / 2, 0],
    shift: [(index - (LINKS - 1) / 2) * PITCH, 0, 0],
  });
});

export const chainLinks = icon(67, posed(links.flat(), { turn: ALONG_THE_DIAGONAL }));
