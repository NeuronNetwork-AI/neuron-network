type Curve = {
  readonly x: readonly number[];
  readonly y: readonly number[];
};

type Segment = {
  readonly width: number;
  readonly slope: number;
};

const at = (list: readonly number[], index: number): number => list[index] ?? 0;

function segmentsOf({ x, y }: Curve): Segment[] {
  return x.slice(1).map((next, i) => {
    const width = next - at(x, i);
    return { width, slope: (at(y, i + 1) - at(y, i)) / width };
  });
}

function tangent(before: Segment | undefined, after: Segment | undefined): number {
  if (!before || !after || before.slope * after.slope <= 0) return 0;
  const first = 2 * after.width + before.width;
  const second = after.width + 2 * before.width;
  return (first + second) / (first / before.slope + second / after.slope);
}

export function pchip(curve: Curve, x: number): number {
  const { x: xs, y: ys } = curve;
  const last = xs.length - 1;
  if (x <= at(xs, 0)) return at(ys, 0);
  if (x >= at(xs, last)) return at(ys, last);
  const i = xs.findIndex((_, index) => x <= at(xs, index + 1));
  const segments = segmentsOf(curve);
  const width = segments[i]?.width ?? 0;
  const [m0, m1] = [tangent(segments[i - 1], segments[i]), tangent(segments[i], segments[i + 1])];
  const t = (x - at(xs, i)) / width;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * at(ys, i) +
    (t3 - 2 * t2 + t) * width * m0 +
    (-2 * t3 + 3 * t2) * at(ys, i + 1) +
    (t3 - t2) * width * m1
  );
}
