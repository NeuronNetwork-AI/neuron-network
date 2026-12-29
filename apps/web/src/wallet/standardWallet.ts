import type { ConnectedWallet, ConnectMode, SendOptions, WalletChoice } from "./wallet.ts";
import type { SignInFields } from "./wordsToSign.ts";

type Account = { readonly address: string };

type SignedIn = {
  readonly account: Account;
  readonly signedMessage: Uint8Array;
  readonly signature: Uint8Array;
};

type StandardFeatures = {
  readonly "standard:connect": {
    connect(options?: { readonly silent: true }): Promise<{ readonly accounts?: Account[] }>;
  };
  readonly "solana:signMessage": {
    signMessage(request: {
      readonly account: Account;
      readonly message: Uint8Array;
    }): Promise<{ readonly signedMessage?: Uint8Array; readonly signature: Uint8Array }[]>;
  };
  readonly "solana:signIn"?: {
    signIn(fields: SignInFields): Promise<SignedIn[]>;
  };
  readonly "solana:signAndSendTransaction"?: {
    signAndSendTransaction(request: {
      readonly account: Account;
      readonly chain: "solana:mainnet";
      readonly transaction: Uint8Array;
      readonly options?: SendOptions;
    }): Promise<{ readonly signature: Uint8Array }[]>;
  };
};

export type StandardWallet = {
  readonly name: string;
  readonly icon?: unknown;
  readonly accounts?: readonly Account[];
  readonly features: StandardFeatures;
};

function haveSameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

function iconOf({ icon }: StandardWallet): string | null {
  return typeof icon === "string" && icon.startsWith("data:image/") ? icon : null;
}

function signerFor(wallet: StandardWallet, account: Account): ConnectedWallet["sign"] {
  return async (message) => {
    const feature = wallet.features["solana:signMessage"];
    const [signed] = await feature.signMessage({ account, message });
    if (!signed) throw new Error("the wallet signed nothing");
    if (signed.signedMessage && !haveSameBytes(signed.signedMessage, message)) {
      throw new Error("the wallet changed the message");
    }
    return signed.signature;
  };
}

function wordsSignerFor(wallet: StandardWallet, account: Account): ConnectedWallet["signWords"] {
  const sign = signerFor(wallet, account);
  const feature = wallet.features["solana:signIn"];
  return async ({ text, signIn }) => {
    const message = new TextEncoder().encode(text);
    if (!feature) return sign(message);
    const [signed] = await feature.signIn(signIn);
    const isSameAccount = signed?.account.address === account.address;
    if (signed && isSameAccount && haveSameBytes(signed.signedMessage, message)) {
      return signed.signature;
    }
    return sign(message);
  };
}

function senderFor(wallet: StandardWallet, account: Account): ConnectedWallet["send"] {
  const feature = wallet.features["solana:signAndSendTransaction"];
  if (!feature) return null;
  return async (transaction, options) => {
    const [sent] = await feature.signAndSendTransaction({
      account,
      chain: "solana:mainnet",
      transaction,
      ...(options && { options }),
    });
    if (!sent) throw new Error("the wallet sent nothing");
    return sent.signature;
  };
}

async function connectTo(wallet: StandardWallet, mode: ConnectMode): Promise<ConnectedWallet> {
  const feature = wallet.features["standard:connect"];
  const { accounts } = await feature.connect(mode === "silent" ? { silent: true } : undefined);
  const account = accounts?.[0] ?? wallet.accounts?.[0];
  if (!account) throw new Error("no account");
  return {
    name: wallet.name,
    address: account.address,
    sign: signerFor(wallet, account),
    signWords: wordsSignerFor(wallet, account),
    send: senderFor(wallet, account),
  };
}

export function standardChoice(wallet: StandardWallet): WalletChoice {
  return {
    name: wallet.name,
    icon: iconOf(wallet),
    connect: (mode) => connectTo(wallet, mode),
  };
}
