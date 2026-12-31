import { describe, expect, it } from "vite-plus/test";
import { advanceMorph, HELD, headFor, resting } from "./morph.ts";
import { createPulse } from "./pulse.ts";

describe("one shape turning into another", () => {
  it("ends on the new shape after 0.9 seconds", () => {
    const leaving = headFor(resting("neuron"), "chain");

    const halfway = advanceMorph(leaving, 0.45);
    const arrived = advanceMorph(halfway, 0.45);

    expect(halfway).toEqual({ from: "neuron", to: "chain", mix: 0.5 });
    expect(arrived.mix).toBe(1);
  });

  it("leaves a change midway for the next one, from where the grains are", () => {
    const underway = advanceMorph(headFor(resting("neuron"), "chain"), 0.6);

    const next = headFor(underway, "block");

    expect(next).toEqual({ from: HELD, to: "block", mix: 0 });
  });

  it("takes 0.6 seconds from where the grains are", () => {
    const underway = advanceMorph(headFor(resting("neuron"), "chain"), 0.45);

    const next = headFor(underway, "block");

    expect(advanceMorph(next, 0.3).mix).toBe(0.5);
    expect(advanceMorph(next, 0.6).mix).toBe(1);
  });

  it("forgets a change that hasn't begun", () => {
    const chosen = headFor(resting("neuron"), "chain");

    expect(headFor(chosen, "block")).toEqual({ from: "neuron", to: "block", mix: 0 });
    expect(headFor(chosen, "neuron")).toEqual({ from: "neuron", to: "neuron", mix: 1 });
  });

  it("goes on with a change that is chosen again", () => {
    const underway = advanceMorph(headFor(resting("neuron"), "chain"), 0.6);

    expect(headFor(underway, "chain")).toEqual(underway);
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
