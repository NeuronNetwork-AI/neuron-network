import { describe, expect, it } from "vite-plus/test";
import { arrive, atRest, fire, isDueToFire, isIncoming, outputChange } from "./firing.ts";

describe("the neuron firing", () => {
  it("lets a neighbour fire first and arrives 2.9 seconds later", () => {
    const firing = atRest();
    fire(firing, 10_000, { isForced: false, canRelay: true, word: "kite" });

    arrive(firing, 12_899);
    expect(firing.pulseStart).toBe(-1e9);
    expect(isIncoming(firing, 11_800)).toBe(true);
    arrive(firing, 12_900);

    expect([firing.pulseStart, firing.flashUntil]).toEqual([12_900, 14_300]);
  });

  it("shows the word when the pulse reaches the end, then clears it", () => {
    const firing = atRest();
    fire(firing, 10_000, { isForced: true, canRelay: false, word: "kite" });

    expect(outputChange(firing, 10_100)).toBeNull();
    expect(outputChange(firing, 12_000)).toEqual({ word: "kite" });
    expect(outputChange(firing, 14_801)).toEqual({ word: null });
  });

  it("ignores a second line that comes at once, but not a click", () => {
    const firing = atRest();
    fire(firing, 10_000, { isForced: false, canRelay: false });
    fire(firing, 11_000, { isForced: false, canRelay: false });
    expect(firing.pulseStart).toBe(10_000);

    fire(firing, 11_100, { isForced: true, canRelay: false });

    expect(firing.pulseStart).toBe(11_100);
  });

  it("fires by itself after six and a half quiet seconds", () => {
    const firing = atRest();

    expect([isDueToFire(firing, 6_500), isDueToFire(firing, 6_501)]).toEqual([false, true]);
  });
});
