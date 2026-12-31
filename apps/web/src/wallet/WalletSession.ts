import type { ConnectedWallet, ConnectMode, WalletChoice } from "./wallet.ts";
import type { WalletMemory } from "./WalletMemory.ts";

const RESUME_TRIES = 12;
const RESUME_PAUSE_MS = 100;

export type WalletState =
  | { readonly kind: "none" }
  | { readonly kind: "returning"; readonly address: string }
  | { readonly kind: "connected"; readonly wallet: ConnectedWallet };

export type WalletSessionParts = {
  readonly memory: WalletMemory;
  readonly findChoices: () => readonly WalletChoice[];
  readonly onConnected: () => void;
  readonly onForgotten: () => void;
};

export const NO_WALLET: WalletState = { kind: "none" };

const pause = () => new Promise((resolve) => setTimeout(resolve, RESUME_PAUSE_MS));

export class WalletSession {
  readonly choices: () => readonly WalletChoice[];
  readonly #memory: WalletMemory;
  readonly #onConnected: () => void;
  readonly #onForgotten: () => void;
  readonly #listeners = new Set<() => void>();
  #state: WalletState;
  #resuming: Promise<ConnectedWallet | null> | null = null;

  constructor({ memory, findChoices, onConnected, onForgotten }: WalletSessionParts) {
    this.choices = findChoices;
    this.#memory = memory;
    this.#onConnected = onConnected;
    this.#onForgotten = onForgotten;
    const address = memory.returningAddress();
    this.#state = address ? { kind: "returning", address } : NO_WALLET;
  }

  readonly state = (): WalletState => this.#state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  current(): ConnectedWallet | null {
    return this.#state.kind === "connected" ? this.#state.wallet : null;
  }

  async connect(choice: WalletChoice): Promise<ConnectedWallet> {
    const wallet = await this.#open(choice, "ask");
    this.#memory.rememberName(choice.name);
    this.#onConnected();
    return wallet;
  }

  resume(): Promise<ConnectedWallet | null> {
    const wallet = this.current();
    if (wallet) return Promise.resolve(wallet);
    this.#resuming ??= this.#reconnect().finally(() => {
      this.#resuming = null;
    });
    return this.#resuming;
  }

  forget(): void {
    this.#memory.forget();
    this.#onForgotten();
    this.#change(NO_WALLET);
  }

  async #reconnect(): Promise<ConnectedWallet | null> {
    const choice = await this.#rememberedChoice();
    if (choice) await this.#open(choice, "silent").catch(() => null);
    const wallet = this.current();
    if (!wallet) this.#giveUpReturning();
    return wallet;
  }

  async #rememberedChoice(): Promise<WalletChoice | null> {
    const name = this.#memory.name();
    if (!name) return null;
    for (let tries = 0; tries < RESUME_TRIES; tries += 1) {
      const choice = this.choices().find((candidate) => candidate.name === name);
      if (choice) return choice;
      await pause();
    }
    return null;
  }

  async #open(choice: WalletChoice, mode: ConnectMode): Promise<ConnectedWallet> {
    const wallet = await choice.connect(mode);
    this.#memory.rememberAddress(wallet.address);
    this.#change({ kind: "connected", wallet });
    return wallet;
  }

  #giveUpReturning(): void {
    this.#memory.forgetAddress();
    this.#change(NO_WALLET);
  }

  #change(state: WalletState): void {
    this.#state = state;
    this.#listeners.forEach((listener) => listener());
  }
}
