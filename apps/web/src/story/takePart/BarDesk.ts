import type { Server } from "../../server/Server.ts";
import type { WalletSession } from "../../wallet/WalletSession.ts";
import type { CastMember } from "../state/storyState.ts";
import { ValueStore } from "../../state/ValueStore.ts";
import { INITIAL_BAR } from "./barState.ts";
import type { BarState } from "./barState.ts";

export type BarParts = {
  readonly server: Server;
  readonly wallet: WalletSession;
  readonly cast: () => readonly CastMember[] | null;
};

export class BarDesk extends ValueStore<BarState> {
  readonly server: Server;
  readonly wallet: WalletSession;
  readonly cast: BarParts["cast"];

  constructor({ server, wallet, cast }: BarParts) {
    super(INITIAL_BAR);
    this.server = server;
    this.wallet = wallet;
    this.cast = cast;
  }

  requestFocus(): void {
    this.change({ focusTurn: this.state().focusTurn + 1 });
  }
}
