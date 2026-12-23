import type { Page } from "playwright-core";

export type CheckupWallet = {
  readonly names: readonly string[];
  readonly address: string;
  readonly connects: boolean;
  readonly sending: "sends" | "refuses" | "waits" | "expires" | "fails" | "cannot";
};

const FAILURES: Partial<Record<CheckupWallet["sending"], string>> = {
  refuses: "User rejected the request",
  expires: "Blockhash not found",
  fails: `Simulation failed: ${"insufficient funds ".repeat(20)}`,
};
const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";

export async function announceCheckupWallets(page: Page, stage: CheckupWallet): Promise<void> {
  await page.addInitScript(
    ({ names, address, connects, sending, failure, icon }) => {
      const connect = async () => {
        if (!connects) throw new Error("User rejected the request");
        return { accounts: [{ address }] };
      };
      const signAndSendTransaction = async () => {
        if (sending === "waits") await new Promise(() => undefined);
        if (failure) throw new Error(failure);
        return [{ signature: new Uint8Array(64).fill(7) }];
      };
      const made = names.map((name, index) => ({
        name,
        icon: index === 0 ? icon : undefined,
        features: {
          "standard:connect": { connect },
          "solana:signMessage": { signMessage: async () => [] },
          ...(sending !== "cannot" && {
            "solana:signAndSendTransaction": { signAndSendTransaction },
          }),
        },
      }));
      addEventListener("wallet-standard:app-ready", (event) => {
        if (event instanceof CustomEvent) event.detail.register(...made);
      });
    },
    { ...stage, failure: FAILURES[stage.sending] ?? null, icon: ICON },
  );
}
