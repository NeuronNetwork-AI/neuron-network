import type { Ends } from "./report.ts";

export const ENDS = 4;

type AddressProps = {
  readonly address: string;
  readonly ends: Ends;
};

const endClass = (isSame: boolean) => (isSame ? "addr__end is-same" : "addr__end");

export function Address({ address, ends }: AddressProps) {
  return (
    <code className="addr">
      <span className={endClass(ends !== "end")}>{address.slice(0, ENDS)}</span>
      <span className="addr__mid">{address.slice(ENDS, -ENDS)}</span>
      <span className={endClass(ends !== "start")}>{address.slice(-ENDS)}</span>
    </code>
  );
}
