import { shortAddress } from "../wallet/address.ts";
import type { Closer, TokenNames, WalletReport } from "./report.ts";
import { amount, tokenName } from "./words.ts";

const SOL_DECIMALS = 9;

function closerWords({ closer, native, lamports, mint }: Closer, tokens: TokenNames): string {
  const who = shortAddress(closer);
  if (native) {
    return `${who} can close your wrapped SOL account and take the ${amount(lamports, SOL_DECIMALS)} SOL in it. Move what's in it to another account of yours.`;
  }
  return `${who} can close your ${tokenName(mint, tokens)} account once it's empty, and keep the small deposit it holds.`;
}

export function ClosersCard({ report }: { readonly report: WalletReport }) {
  return (
    <section className="card cu__card is-warn">
      <h2 className="cu__h">Someone else can close your token accounts</h2>
      <p>
        Only whoever holds this right can give it up, so the check-up can&apos;t remove it for you.
      </p>
      <ul className="cu__perms">
        {report.closers.map((closer, index) => (
          <li className="cu__perm" key={`${index} ${closer.mint} ${closer.closer}`}>
            <div>
              <p className="cu__perm-h">
                <b>{tokenName(closer.mint, report.tokens)}</b>
              </p>
              <p className="cu__meta">{closerWords(closer, report.tokens)}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
