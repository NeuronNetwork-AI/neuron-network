import { shortAddress } from "../wallet/address.ts";
import type { Report } from "./report.ts";

const WHAT = {
  mint: "a token's mint",
  program: "a program",
  other: "an account a program keeps",
} as const;

type TokenAccountProps = {
  readonly wallet: string;
  readonly onCheck: (address: string) => void;
};

export function TokenAccount({ wallet, onCheck }: TokenAccountProps) {
  return (
    <div className="card cu__card">
      <h2 className="cu__h">That&apos;s a token account, not a wallet</h2>
      <p>{`It holds one kind of token for the wallet ${shortAddress(wallet)}. Check that wallet instead.`}</p>
      <button
        type="button"
        className="btn btn--secondary btn--small"
        onClick={() => onCheck(wallet)}
      >
        {`Check ${shortAddress(wallet)}`}
      </button>
    </div>
  );
}

export function NotAWallet({ what }: Pick<Extract<Report, { kind: "not-a-wallet" }>, "what">) {
  return (
    <div className="card cu__card">
      <h2 className="cu__h">That address isn&apos;t a wallet</h2>
      <p>{`It's ${WHAT[what]}. The check-up reads wallets: paste the address you send from and receive at.`}</p>
    </div>
  );
}
