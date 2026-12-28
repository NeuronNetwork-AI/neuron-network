import { describe, expect, it } from "vite-plus/test";
import { advanceMorph, headFor, resting } from "./morph.ts";
import { createPulse } from "./pulse.ts";

describe("one shape turning into another", () => {
  it("ends on the new shape after 1.2 seconds", () => {
    const leaving = headFor(resting("neuron"), "chain");

    const halfway = advanceMorph(leaving, 0.6);
    const arrived = advanceMorph(halfway, 0.6);

    expect(halfway).toEqual({ from: "neuron", to: "chain", waiting: null, mix: 0.5 });
    expect(arrived.mix).toBe(1);
  });

  it("finishes the change it is in, faster, before it starts the next one", () => {
    const underway = advanceMorph(headFor(resting("neuron"), "chain"), 0.6);
    const interrupted = headFor(underway, "block");
    expect(interrupted).toMatchObject({ from: "neuron", to: "chain", waiting: "block" });

    const next = advanceMorph(interrupted, 0.25);

    expect(next).toEqual({ from: "chain", to: "block", waiting: null, mix: 0 });
  });

  it("forgets the next one when the reader turns back", () => {
    const underway = advanceMorph(headFor(resting("neuron"), "chain"), 0.6);

    const turnedBack = headFor(headFor(underway, "block"), "chain");

    expect(turnedBack).toEqual(underway);
  });
});

describe("the signal along the branches", () => {
  it("starts at the far end when a line of the story ends", () => {
    const pulse = createPulse();
    pulse.fire();

    expect(pulse.advance(0.1)).toBeCloseTo(-1.025);
  });

  it("isn't restarted by a line that ends while it travels", () => {
    const pulse = createPulse();
    pulse.fire();
    pulse.advance(1);

    pulse.fire();

    expect(pulse.advance(0)).toBeCloseTo(-0.35);
  });

  it("starts by itself after five seconds without one", () => {
    const pulse = createPulse();
    expect(pulse.advance(5)).toBe(1.6);

    pulse.advance(0.1);

    expect(pulse.advance(0)).toBe(-1.1);
  });
});
