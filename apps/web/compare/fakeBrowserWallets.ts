import type { Page } from "playwright-core";

export type Signing = "signs" | "refuses" | "never-answers";

export type BrowserWallet = {
  readonly name: string;
  readonly address: string;
  readonly connects: boolean;
  readonly signing: Signing;
};

export async function announceWallets(
  page: Page,
  wallets: readonly BrowserWallet[],
): Promise<void> {
  await page.addInitScript((faked) => {
    const made = faked.map(({ name, address, connects, signing }) => ({
      name,
      features: {
        "standard:connect": {
          connect: async () => {
            if (!connects) throw new Error("User rejected the request");
            return { accounts: [{ address }] };
          },
        },
        "solana:signMessage": {
          signMessage: async ({ message }: { message: Uint8Array }) => {
            if (signing === "refuses") throw new Error("User rejected the request");
            if (signing === "never-answers") await new Promise(() => undefined);
            return [{ signedMessage: message, signature: new Uint8Array([9, 8, 7]) }];
          },
        },
      },
    }));
    addEventListener("wallet-standard:app-ready", (event) => {
      if (event instanceof CustomEvent) event.detail.register(...made);
    });
  }, wallets);
}
