import { shortAddress } from "../../../wallet/address.ts";
import type { WalletChoice } from "../../../wallet/wallet.ts";
import type { Desk } from "../../desk/Desk.ts";
import { connectWith } from "../../holder/openWallet.ts";
import type { WalletList } from "../../holder/walletWindow.ts";
import { usePart } from "../useDesk.ts";
import { NoWallet } from "./NoWallet.tsx";

const initialOf = (name: string) => name.slice(0, 1).toUpperCase();

type ChoiceProps = {
  readonly desk: Desk;
  readonly choice: WalletChoice;
  readonly isPicked: boolean;
};

function Choice({ desk, choice, isPicked }: ChoiceProps) {
  const { name, icon } = choice;
  return (
    <button
      className="wallet__pick"
      type="button"
      disabled={isPicked}
      onClick={() => void connectWith(desk, choice)}
    >
      {icon ? (
        <img src={icon} alt="" width="30" height="30" />
      ) : (
        <span className="wallet__initial">{initialOf(name)}</span>
      )}
      <span className="wallet__name">{name}</span>
    </button>
  );
}

function Items({ desk, list }: { readonly desk: Desk; readonly list: WalletList }) {
  switch (list.kind) {
    case "empty":
      return null;
    case "looking":
      return <p className="wallet__none wait">Looking for wallets in this browser…</p>;
    case "no-wallet":
      return <NoWallet />;
    case "choices":
      return list.choices.map((choice) => (
        <Choice key={choice.name} desk={desk} choice={choice} isPicked={list.isPicked} />
      ));
    case "signing":
      return (
        <div className="wallet__pick">
          <span className="wallet__initial">{initialOf(list.name || "W")}</span>
          <span className="wallet__name">{list.name || "Wallet"}</span>
          <span className="wallet__note">{shortAddress(list.address)}</span>
        </div>
      );
  }
}

export function WalletListView({ desk }: { readonly desk: Desk }) {
  const list = usePart(desk, (state) => state.walletWindow.list);
  return (
    <div className="wallet__list">
      <Items desk={desk} list={list} />
    </div>
  );
}
