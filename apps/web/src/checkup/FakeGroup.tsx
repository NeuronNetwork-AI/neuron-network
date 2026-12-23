import { Address } from "./Address.tsx";
import { fakeWords } from "./fakeWords.ts";
import type { Group } from "./groups.ts";
import { RealSide } from "./RealSide.tsx";
import type { Fake, TokenNames } from "./report.ts";
import { TxLink } from "./TxLink.tsx";

type FakeGroupProps = {
  readonly fakes: Group<Fake>;
  readonly tokens: TokenNames;
  readonly isHidden: boolean;
};

export function FakeGroup({ fakes, tokens, isHidden }: FakeGroupProps) {
  const [first] = fakes;
  const ends = fakes.some((fake) => fake.ends === "both") ? "both" : first.ends;
  return (
    <dl className="cu__pair" hidden={isHidden}>
      <RealSide address={first.imitates} ends={ends} dealings={first.real} />
      {fakes.map((fake) => (
        <div className="cu__side is-fake" key={fake.fake}>
          <dt className="cu__tag">Fake</dt>
          <dd>
            <Address address={fake.fake} ends={fake.ends} />
            <span className="cu__meta">
              {fakeWords(fake, tokens)} <TxLink sig={fake.sig} />
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
