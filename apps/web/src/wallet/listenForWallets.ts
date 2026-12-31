import { isRecord } from "../server/records.ts";
import { phantomChoice } from "./phantomWallet.ts";
import { standardChoice } from "./standardWallet.ts";
import type { StandardWallet } from "./standardWallet.ts";
import type { WalletChoice } from "./wallet.ts";

const NEEDED_FEATURES = ["standard:connect", "solana:signMessage"];

function canSignMessages(wallet: unknown): wallet is StandardWallet {
  if (!isRecord(wallet) || !isRecord(wallet["features"])) return false;
  const { features } = wallet;
  return NEEDED_FEATURES.every((feature) => Boolean(features[feature]));
}

function walletRegistry(found: Map<string, StandardWallet>) {
  return Object.freeze({
    register: (...wallets: unknown[]) => {
      wallets
        .filter(canSignMessages)
        .filter(({ name }) => !found.has(name))
        .forEach((wallet) => found.set(wallet.name, wallet));
      return () => undefined;
    },
  });
}

function phantomChoices(): WalletChoice[] {
  const phantom = window.phantom?.solana;
  return phantom?.isPhantom ? [phantomChoice(phantom)] : [];
}

export function listenForWallets(): () => readonly WalletChoice[] {
  const found = new Map<string, StandardWallet>();
  const registry = walletRegistry(found);
  window.addEventListener("wallet-standard:register-wallet", (event) => {
    if (event instanceof CustomEvent && typeof event.detail === "function") event.detail(registry);
  });
  window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: registry }));
  return () => (found.size > 0 ? [...found.values()].map(standardChoice) : phantomChoices());
}
