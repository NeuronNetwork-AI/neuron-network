import { shortAddress } from "../wallet/address.ts";
import { groupedBy } from "./groups.ts";
import { handoverWords } from "./handoverWords.ts";
import type { WalletReport } from "./report.ts";
import { TxLink } from "./TxLink.tsx";
import { date, plural } from "./words.ts";

export function HandoversCard({ report }: { readonly report: WalletReport }) {
  const groups = groupedBy(report.handovers, ({ to, time }) => `${to} ${date(time)}`);
  return (
    <section className="card cu__card is-danger">
      <h2 className="cu__h">Token accounts you handed over</h2>
      <p>
        Your wallet signed transactions that made someone else the owner of these token accounts.
        What was in them became theirs. If you didn&apos;t mean to, the site that asked you to sign
        was a drainer. Don&apos;t sign anything there again.
      </p>
      <ul className="cu__perms">
        {groups.map((group) => {
          const [{ to, time, sig }] = group;
          return (
            <li className="cu__perm" key={`${to} ${date(time)}`}>
              <div>
                <p className="cu__perm-h">
                  <b>{date(time)}</b>
                  {` · ${plural(group.length, "token account", "token accounts")} to ${shortAddress(to)}`}
                </p>
                <p className="cu__meta">
                  {handoverWords(group, report.tokens)}
                  <TxLink sig={sig} />
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
