import { plural, sol } from "../format/numbers.ts";
import { FullAddressLink } from "../parts/links.tsx";
import { Folded } from "../parts/Section.tsx";
import type { Account } from "../rpc/parseAccount.ts";

export function AccountDetails({ address, account }: { address: string; account: Account }) {
  return (
    <Folded title="Account details">
      <dl className="kvs">
        <dt>Address</dt>
        <dd className="mono">{address}</dd>
        <dt>Balance</dt>
        <dd>{sol(account.lamports)}</dd>
        <dt>
          Owned by<span className="hint">the program allowed to change it</span>
        </dt>
        <dd>
          <FullAddressLink address={account.owner} />
        </dd>
        <dt>Program</dt>
        <dd>{account.executable ? "Yes, this account is code" : "No"}</dd>
        <dt>Stores</dt>
        <dd>{plural(account.data.length, "byte")}</dd>
      </dl>
    </Folded>
  );
}
