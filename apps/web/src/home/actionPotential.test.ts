import { describe, expect, it } from "vite-plus/test";
import { pulseAt } from "./actionPotential.ts";

describe("where the action potential is", () => {
  it("runs from the branch tips down the axon in 2.2 seconds", () => {
    expect(pulseAt(1000, 1000)).toBeCloseTo(-1.1);
    expect(pulseAt(2100, 1000)).toBeCloseTo(0.025);
    expect(pulseAt(3200, 1000)).toBeCloseTo(1.15);
  });

  it("is at rest before it starts and after it is spent", () => {
    expect(pulseAt(999, 1000)).toBe(-9);
    expect(pulseAt(3600, 1000)).toBe(-9);
  });
});
