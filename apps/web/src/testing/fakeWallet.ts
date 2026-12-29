import type { StandardWallet } from "../wallet/standardWallet.ts";

export const WALLET_ADDRESS = "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz";

type SignIn = NonNullable<StandardWallet["features"]["solana:signIn"]>["signIn"];

type FakeWalletOptions = {
  readonly name?: string;
  readonly icon?: string;
  readonly refuses?: boolean;
  readonly signs?: (message: Uint8Array) => Uint8Array | Promise<Uint8Array>;
  readonly signIn?: SignIn;
};

export type FakeWallet = StandardWallet & { readonly asked: readonly string[] };

export function fakeWallet(options: FakeWalletOptions = {}): FakeWallet {
  const { name = "Testwallet", icon, refuses = false, signs = (message) => message } = options;
  const { signIn } = options;
  const asked: string[] = [];
  return {
    name,
    icon,
    asked,
    features: {
      "standard:connect": {
        connect: async (request) => {
          asked.push(request?.silent ? "silent" : "prompt");
          if (refuses) throw new Error("User rejected the request");
          return { accounts: [{ address: WALLET_ADDRESS }] };
        },
      },
      "solana:signMessage": {
        signMessage: async ({ message }) => [
          { signedMessage: await signs(message), signature: new Uint8Array([9, 8, 7]) },
        ],
      },
      ...(signIn && { "solana:signIn": { signIn } }),
    },
  };
}

type Registry = { readonly register: (...wallets: readonly StandardWallet[]) => void };

export function announceWallets(...wallets: readonly StandardWallet[]): void {
  const detail = (registry: Registry) => registry.register(...wallets);
  window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail }));
}
