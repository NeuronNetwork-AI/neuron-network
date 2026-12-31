import { shortAddress } from "../../../wallet/address.ts";
import { useWallet } from "../../../wallet/useWallet.ts";
import type { Desk } from "../../desk/Desk.ts";
import { disconnect } from "../../holder/holderPass.ts";
import { openWallet } from "../../holder/openWallet.ts";
import { heldModel } from "../../models/choice.ts";
import type { Model } from "../../models/model.ts";
import { usePart } from "../useDesk.ts";
import { SideButton } from "./SideRow.tsx";
import { holdingOf } from "./walletHolding.ts";
import type { Holding } from "./walletHolding.ts";

type ModelProps = {
  readonly desk: Desk;
  readonly model: Model;
};

function Connected({ desk, model, holding }: ModelProps & { readonly holding: Holding }) {
  return (
    <>
      <p className="side__address">{shortAddress(holding.address)}</p>
      <p className="side__small">{holding.words}</p>
      {!holding.isHeld && <SideButton onPress={() => openWallet(desk, model)}>Sign in</SideButton>}
      <SideButton onPress={() => disconnect(desk)}>Disconnect</SideButton>
    </>
  );
}

function Unconnected({ desk, model }: ModelProps) {
  return (
    <>
      <SideButton onPress={() => openWallet(desk, model)}>Connect wallet</SideButton>
      <p className="side__small">NEURON holders can talk to our larger models.</p>
    </>
  );
}

export function WalletRows({ desk }: { readonly desk: Desk }) {
  const model = heldModel(usePart(desk, (state) => state.models));
  const pass = usePart(desk, (state) => state.pass);
  const session = useWallet();
  const holding = holdingOf(pass, session.kind === "connected" ? session.wallet : null);
  if (!model) return null;
  return (
    <section className="side__wallet" aria-label="Wallet">
      {holding ? (
        <Connected desk={desk} model={model} holding={holding} />
      ) : (
        <Unconnected desk={desk} model={model} />
      )}
    </section>
  );
}
