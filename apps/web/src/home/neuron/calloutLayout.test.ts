import { expect, test } from "vite-plus/test";
import { IDENTITY } from "../math/mat3.ts";
import { createCalloutLayout } from "./calloutLayout.ts";

const SCREEN = { width: 1280, height: 600, scale: 2, centreY: 0, rotation: IDENTITY };

test("a label never hangs below the part it names, where the title is", () => {
  const anchors = { in: [-0.4, 0.5, 0], math: [0, 0, 0], out: [0.4, -0.6, 0] } as const;
  const layout = createCalloutLayout();

  const { anchor, end } = layout(SCREEN, anchors, "out");

  expect(end.y).toBeLessThanOrEqual(anchor.y);
  expect(end.x).toBeCloseTo(anchor.x + 64);
});
