import { Address } from "./Address.tsx";
import type { Dealings, Ends } from "./report.ts";
import { date, times } from "./words.ts";

type RealSideProps = {
  readonly address: string;
  readonly ends: Ends;
  readonly dealings: Dealings | null;
};

function dealingsWords({ paid, got, last }: Dealings): string {
  const parts = paid ? [`You paid it ${times(paid)}`] : [];
  if (got) parts.push(`${parts.length ? "it" : "It"} paid you ${times(got)}`);
  return `${parts.join(" and ")}, last on ${date(last)}`;
}

export function RealSide({ address, ends, dealings }: RealSideProps) {
  return (
    <div className="cu__side">
      <dt className="cu__tag">Real</dt>
      <dd>
        <Address address={address} ends={ends} />
        {dealings && <span className="cu__meta">{dealingsWords(dealings)}</span>}
      </dd>
    </div>
  );
}
