import type { MathSample } from "./zoomData.ts";

const SHOWN_TERMS = 8;

const signed = (value: number): string => (value < 0 ? `(${value})` : String(value));

export function Equation({ math }: { readonly math: MathSample }) {
  const terms = math.x
    .slice(0, SHOWN_TERMS)
    .map((x, i) => `${signed(x)}×${signed(math.col[i] ?? 0)}`);
  return (
    <p className="zm-eq">
      <span className="zm-eq__label">{`“${math.word}” × the lit column`}</span>
      <span className="zm-eq__terms">{`${terms.join(" + ")} + … 56 more`}</span>
      <span className="zm-eq__sum">{`= ${math.sum.toLocaleString("en-US")}`}</span>
    </p>
  );
}

export function MathPatch({ math }: { readonly math: MathSample }) {
  return (
    <>
      <div className="zm-grid">
        {math.patch.flatMap((row, r) =>
          row.map((value, c) => (
            <span
              key={`${r}-${c}`}
              className={c === math.litColumn ? "is-col" : undefined}
              style={{ "--d": `${(r * 12 + c) * 6}ms` }}
            >
              {value}
            </span>
          )),
        )}
      </div>
      <Equation math={math} />
    </>
  );
}
