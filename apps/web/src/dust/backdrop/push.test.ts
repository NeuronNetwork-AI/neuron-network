import { expect, test } from "vite-plus/test";
import { createPush } from "./push.ts";

test("the dust slides to its new place, slowing down, and then stops", () => {
  const push = createPush();
  expect(push.isMoving()).toBe(false);

  push.set(1);
  const early = push.step(170);
  const later = push.step(170);

  expect(early).toBeCloseTo(0.632, 3);
  expect(later).toBeCloseTo(0.865, 3);
  expect(push.isMoving()).toBe(true);
  expect(push.step(5000)).toBe(1);
  expect(push.isMoving()).toBe(false);
});
