import { lerp3, norm, scale } from "../../math/vec3.ts";
import type { Vec3 } from "../../math/vec3.ts";
import { box, BRIGHT, FAINT, icon, LINE, SOFT, THIN, tube } from "./parts.ts";

const RADIUS = 0.82;
const STEPS = 48;
const MERIDIANS = 12;
const PARALLELS = 7;
const CITIES = 16;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const ROOF = 0.2;

const onSphere = (up: number, around: number): Vec3 => {
  const wide = Math.cos(up);
  return [
    RADIUS * wide * Math.sin(around),
    RADIUS * Math.sin(up),
    RADIUS * wide * Math.cos(around),
  ];
};

const stepsOf = (at: (share: number) => Vec3) =>
  Array.from({ length: STEPS + 1 }, (_, step) => at(step / STEPS));

const meridians = Array.from({ length: MERIDIANS }, (_, index) =>
  stepsOf((share) => onSphere(Math.PI * (share - 0.5), (2 * Math.PI * index) / MERIDIANS)),
);
const parallels = Array.from({ length: PARALLELS }, (_, index) =>
  stepsOf((share) =>
    onSphere(Math.PI * ((index + 1) / (PARALLELS + 1) - 0.5), 2 * Math.PI * share),
  ),
);

const cities = Array.from({ length: CITIES }, (_, index) =>
  onSphere(Math.asin(1 - (2 * (index + 0.5)) / CITIES) * 0.8, index * GOLDEN),
);

function flight(from: Vec3, to: Vec3): readonly Vec3[] {
  return stepsOf((share) => {
    const height = RADIUS + ROOF * Math.sin(Math.PI * share);
    return scale(norm(lerp3(from, to, share)), height);
  });
}

const flights = cities.flatMap((from, index) =>
  [3, 5].flatMap((hop) => {
    const to = cities[index + hop];
    return to ? [tube(flight(from, to), THIN, hop === 3 ? LINE : SOFT)] : [];
  }),
);

const lamps = cities.map((at) => {
  const lamp = box(at, [0.022, 0.022, 0.022], BRIGHT);
  return { ...lamp, weight: 8 * lamp.weight };
});

export const linkedGlobe = icon(127, [
  ...[...meridians, ...parallels].map((points) => tube(points, THIN, FAINT)),
  ...flights,
  ...lamps,
]);
