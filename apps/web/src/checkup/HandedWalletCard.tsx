import { shortAddress } from "../wallet/address.ts";

export function HandedWalletCard({ owner }: { readonly owner: string }) {
  return (
    <div className="card cu__card is-danger">
      <h2 className="cu__h">This wallet was handed to a program</h2>
      <p>
        {`A transaction made ${shortAddress(owner)}, a program, the owner of this wallet's account. Since then the SOL in it moves only as that program says, and that can't be undone. Stop using this wallet, and don't send anything to it.`}
      </p>
      <p className="cu__tech">
        Technically: the account&apos;s owner is <code>{owner}</code>, not the System Program, and
        it holds no data.
      </p>
    </div>
  );
}
