export type Point = { readonly x: number; readonly y: number };

export type Neuron = Point & {
  readonly size: number;
  readonly twigs: readonly Curve[];
};

export type Curve = {
  readonly start: Point;
  readonly bend: Point;
  readonly end: Point;
};

export type Axon = Curve & {
  readonly from: number;
  readonly to: number;
  readonly length: number;
};

export type Network = {
  readonly neurons: readonly Neuron[];
  readonly axons: readonly Axon[];
};

export type Random = () => number;

const SPACING = 148;
const JITTER = 0.72;
const REACHES = 2;
const TWIGS = 5;

const around = (random: Random, spread: number) => (random() - 0.5) * spread;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function curve(start: Point, end: Point, sway: number): Curve {
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  const bend = {
    x: middle.x - (end.y - start.y) * sway,
    y: middle.y + (end.x - start.x) * sway,
  };
  return { start, bend, end };
}

function twigsAt(center: Point, random: Random): Curve[] {
  const turned = random() * Math.PI;
  return Array.from({ length: TWIGS }, (_, index) => {
    const angle = turned + (index / TWIGS) * 2 * Math.PI + around(random, 0.7);
    const reach = 16 + random() * 26;
    const tip = { x: center.x + Math.cos(angle) * reach, y: center.y + Math.sin(angle) * reach };
    return curve(center, tip, around(random, 0.7));
  });
}

function placeNeurons(width: number, height: number, random: Random): Neuron[] {
  const columns = Math.max(2, Math.round(width / SPACING));
  const rows = Math.max(2, Math.round(height / SPACING));
  return Array.from({ length: columns * rows }, (_, index) => {
    const column = (index % columns) + 0.5 + around(random, JITTER);
    const row = Math.floor(index / columns) + 0.5 + around(random, JITTER);
    const center = { x: (column / columns) * width, y: (row / rows) * height };
    return { ...center, size: 1.8 + random() * 1.8, twigs: twigsAt(center, random) };
  });
}

function nearestTo(neurons: readonly Neuron[], index: number): number[] {
  const here = neurons[index];
  if (!here) return [];
  return neurons
    .map((neuron, other) => ({ other, away: distance(here, neuron) }))
    .filter(({ other }) => other !== index)
    .toSorted((a, b) => a.away - b.away)
    .slice(0, REACHES)
    .map(({ other }) => other);
}

function axonBetween(neurons: readonly Neuron[], from: number, to: number, random: Random) {
  const [start, end] = [neurons[from], neurons[to]];
  if (!start || !end) return [];
  const path = curve({ x: start.x, y: start.y }, { x: end.x, y: end.y }, around(random, 0.5));
  return [{ ...path, from, to, length: Math.max(1, distance(start, end)) }];
}

export function growNetwork(width: number, height: number, random: Random): Network {
  const neurons = placeNeurons(width, height, random);
  const pairs = neurons.flatMap((_, from) =>
    nearestTo(neurons, from).map((to) => `${Math.min(from, to)} ${Math.max(from, to)}`),
  );
  const axons = [...new Set(pairs)].flatMap((pair) => {
    const [from = 0, to = 0] = pair.split(" ").map(Number);
    return axonBetween(neurons, from, to, random);
  });
  return { neurons, axons };
}

export function pointOn({ start, bend, end }: Curve, along: number): Point {
  const left = 1 - along;
  return {
    x: left * left * start.x + 2 * left * along * bend.x + along * along * end.x,
    y: left * left * start.y + 2 * left * along * bend.y + along * along * end.y,
  };
}
