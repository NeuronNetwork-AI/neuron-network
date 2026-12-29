import { Address } from "./Address.tsx";
import { RealSide } from "./RealSide.tsx";
import type { Loss, TokenNames } from "./report.ts";
import { TxLink } from "./TxLink.tsx";
import { date, movedWords, times } from "./words.ts";

type LossCardProps = {
  readonly loss: Loss;
  readonly tokens: TokenNames;
};

export function LossCard({ loss, tokens }: LossCardProps) {
  const { real, ends } = loss;
  const known = real && real.paid ? `paid ${times(real.paid)}` : "dealt with";
  return (
    <div className="card cu__card is-danger">
      <h2 className="cu__h">{`You sent ${movedWords(loss, tokens)} to a fake address on ${date(loss.at)}`}</h2>
      <p>
        {`It looks like an address you've ${known}.`}
        {loss.dustFirst ? " It had sent you a tiny amount first, so it was in your history." : ""}
        {" A payment on Solana can't be taken back."}
      </p>
      <dl className="cu__pair">
        <RealSide address={loss.imitates} ends={ends} dealings={real} />
        <div className="cu__side is-fake">
          <dt className="cu__tag">Fake</dt>
          <dd>
            <Address address={loss.fake} ends={ends} />
          </dd>
        </div>
      </dl>
      <p className="cu__more">
        <TxLink sig={loss.sig} />
      </p>
    </div>
  );
}
