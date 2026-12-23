import { shortAddress } from "../../../wallet/address.ts";
import { useWallet } from "../../../wallet/useWallet.ts";
import type { Desk } from "../../desk/Desk.ts";
import { setRail } from "../../desk/drawer.ts";
import { disconnect } from "../../holder/holderPass.ts";
import { openWallet } from "../../holder/openWallet.ts";
import { readPass } from "../../holder/passes.ts";
import { heldModel } from "../../models/choice.ts";
import type { Model } from "../../models/model.ts";
import { Icon } from "../Icon.tsx";
import { usePart } from "../useDesk.ts";
import { holdingOf } from "./walletHolding.ts";
import type { Holding } from "./walletHolding.ts";

type CardProps = {
  readonly desk: Desk;
  readonly model: Model;
  readonly holding: Holding | null;
};

function Who({ desk, holding }: { readonly desk: Desk; readonly holding: Holding }) {
  return (
    <div className="side__who">
      <span className="side__who-icon">
        <Icon name="wallet" />
      </span>
      <span className="side__who-text">
        <b>{shortAddress(holding.address)}</b>
        <span className={holding.isHeld ? "is-held" : undefined}>{holding.words}</span>
      </span>
      <button
        className="icon-btn"
        type="button"
        title="Disconnect"
        aria-label="Disconnect the wallet"
        onClick={() => disconnect(desk)}
      >
        <Icon name="leave" />
      </button>
    </div>
  );
}

function Card({ desk, model, holding }: CardProps) {
  const open = () => openWallet(desk, model);
  if (holding) {
    return (
      <>
        <Who desk={desk} holding={holding} />
        {!holding.isHeld && (
          <button className="btn btn--secondary btn--small" type="button" onClick={open}>
            {`Sign in for ${model.name}`}
          </button>
        )}
      </>
    );
  }
  return (
    <>
      <p>{`Hold NEURON? Connect your wallet to talk to ${model.name}, our larger model.`}</p>
      <button className="btn btn--secondary btn--small" type="button" onClick={open}>
        <Icon name="wallet" />
        Connect wallet
      </button>
    </>
  );
}

export function WalletCard({ desk }: { readonly desk: Desk }) {
  const models = usePart(desk, (state) => state.models);
  const pass = usePart(desk, (state) => state.pass);
  const state = useWallet();
  const model = heldModel(models);
  const holding = holdingOf(pass, state.kind === "connected" ? state.wallet : null);
  const fromIcon = () => {
    if (desk.wallet.current() || readPass(desk)) setRail(desk, false);
    else openWallet(desk, model);
  };
  return (
    <>
      <div className="side__wallet" hidden={!model}>
        {model && <Card desk={desk} model={model} holding={holding} />}
      </div>
      <button
        className="icon-btn side__wallet-icon"
        type="button"
        hidden={!model}
        aria-label={holding ? `Wallet ${shortAddress(holding.address)}` : "Connect a wallet"}
        onClick={fromIcon}
      >
        <Icon name="wallet" />
      </button>
    </>
  );
}
