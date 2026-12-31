import type { Server } from "../server/Server.ts";
import type { WalletSession } from "../wallet/WalletSession.ts";
import { INITIAL_PICKS } from "./picksState.ts";
import type { Panel, PicksState } from "./picksState.ts";

export class PicksDesk {
  readonly server: Server;
  readonly wallet: WalletSession;
  readonly #listeners = new Set<() => void>();
  #state: PicksState = INITIAL_PICKS;

  constructor(server: Server, wallet: WalletSession) {
    this.server = server;
    this.wallet = wallet;
  }

  readonly state = (): PicksState => this.#state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  change(changes: Partial<PicksState>): void {
    this.#state = { ...this.#state, ...changes };
    this.#listeners.forEach((listener) => listener());
  }

  show(panel: Panel, changes: Partial<PicksState> = {}): void {
    this.change({ ...changes, panel, turn: this.#state.turn + 1 });
  }
}
