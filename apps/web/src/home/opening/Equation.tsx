import type { MathSample } from "./mathSample.ts";

const SHOWN_TERMS = 6;

const signed = (value: number): string => (value < 0 ? `(${value})` : String(value));

export function Equation({ math }: { readonly math: MathSample }) {
  const terms = math.inputs
    .slice(0, SHOWN_TERMS)
    .map((input, i) => `${signed(input)}×${signed(math.column[i] ?? 0)}`);
  return (
    <p className="how__sum">
      {`“${math.word}”: ${terms.join(" + ")} + ${math.inputs.length - SHOWN_TERMS} more = `}
      <b>{math.sum.toLocaleString("en-US")}</b>
    </p>
  );
}
