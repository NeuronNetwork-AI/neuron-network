import type { ConnectedWallet, ConnectMode, WalletChoice } from "./wallet.ts";

export type PhantomProvider = {
  readonly isPhantom?: boolean;
  connect(options?: { readonly onlyIfTrusted: true }): Promise<{
    readonly publicKey: { toString(): string };
  }>;
  signMessage(message: Uint8Array, display: "utf8"): Promise<{ readonly signature: Uint8Array }>;
};

declare global {
  interface Window {
    readonly phantom?: { readonly solana?: PhantomProvider };
  }
}

async function connectTo(phantom: PhantomProvider, mode: ConnectMode): Promise<ConnectedWallet> {
  const options = mode === "silent" ? ({ onlyIfTrusted: true } as const) : undefined;
  const { publicKey } = await phantom.connect(options);
  const sign: ConnectedWallet["sign"] = async (message) =>
    (await phantom.signMessage(message, "utf8")).signature;
  return {
    name: "Phantom",
    address: publicKey.toString(),
    sign,
    signWords: ({ text }) => sign(new TextEncoder().encode(text)),
    send: null,
  };
}

export function phantomChoice(phantom: PhantomProvider): WalletChoice {
  return { name: "Phantom", icon: null, connect: (mode) => connectTo(phantom, mode) };
}
