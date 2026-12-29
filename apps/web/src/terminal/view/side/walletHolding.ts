import type { ConnectedWallet } from "../../../wallet/wallet.ts";
import type { Pass } from "../../../wallet/pass.ts";
import { dollars } from "../../words.ts";

export type Holding = {
  readonly address: string;
  readonly isHeld: boolean;
  readonly words: string;
};

export function holdingOf(pass: Pass | null, wallet: ConnectedWallet | null): Holding | null {
  if (pass && (!wallet || pass.wallet === wallet.address)) {
    const words = pass.minUsd ? `Holds at least ${dollars(pass.minUsd)} of NEURON` : "Holds NEURON";
    return { address: pass.wallet, isHeld: true, words };
  }
  return wallet ? { address: wallet.address, isHeld: false, words: "Connected" } : null;
}
