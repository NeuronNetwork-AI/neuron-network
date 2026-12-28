import type { Network, Random } from "./network.ts";

export type Pulse = {
  readonly axon: number;
  readonly isBackward: boolean;
  readonly along: number;
};

export type Activity = {
  readonly glows: readonly number[];
  readonly pulses: readonly Pulse[];
  readonly untilNext: number;
};

const PULSE_SPEED = 130;
const GLOW_FADE = 1.5;
const PASSES_ON = 0.6;
const MOST_PULSES = 26;
const LONGEST_STEP = 0.1;

export const atRest = ({ neurons }: Network): Activity => ({
  glows: neurons.map(() => 0),
  pulses: [],
  untilNext: 0,
});

function targetOf({ axons }: Network, { axon, isBackward }: Pulse): number | undefined {
  return isBackward ? axons[axon]?.from : axons[axon]?.to;
}

function pulsesOutOf({ axons }: Network, neuron: number, except?: number): Pulse[] {
  return axons.flatMap(({ from, to }, axon) => {
    if (axon === except || (from !== neuron && to !== neuron)) return [];
    return [{ axon, isBackward: to === neuron, along: 0 }];
  });
}

function moved(network: Network, pulses: readonly Pulse[], seconds: number): Pulse[] {
  return pulses.map((pulse) => {
    const length = network.axons[pulse.axon]?.length ?? 1;
    return { ...pulse, along: pulse.along + (seconds * PULSE_SPEED) / length };
  });
}

function passedOn(network: Network, arrived: readonly Pulse[], random: Random): Pulse[] {
  return arrived
    .filter(() => random() < PASSES_ON)
    .flatMap((pulse) => pulsesOutOf(network, targetOf(network, pulse) ?? -1, pulse.axon));
}

export function advance(
  activity: Activity,
  network: Network,
  elapsed: number,
  random: Random,
): Activity {
  const seconds = Math.min(elapsed, LONGEST_STEP);
  const pulses = moved(network, activity.pulses, seconds);
  const arrived = pulses.filter(({ along }) => along >= 1);
  const isDue = activity.untilNext <= seconds;
  const first = isDue ? Math.floor(random() * network.neurons.length) : null;
  const lit = new Set([first, ...arrived.map((pulse) => targetOf(network, pulse))]);
  const started = first === null ? [] : pulsesOutOf(network, first);
  const travelling = pulses.filter(({ along }) => along < 1);
  return {
    glows: activity.glows.map((glow, neuron) =>
      lit.has(neuron) ? 1 : glow * Math.exp(-GLOW_FADE * seconds),
    ),
    pulses: [...travelling, ...passedOn(network, arrived, random), ...started].slice(
      0,
      MOST_PULSES,
    ),
    untilNext: isDue ? 0.35 + random() * 0.6 : activity.untilNext - seconds,
  };
}
