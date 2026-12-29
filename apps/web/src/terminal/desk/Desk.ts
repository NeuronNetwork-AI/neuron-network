import type { DeviceStorage } from "../../page/deviceStorage.ts";
import { hasNewEntries } from "../conversation/conversation.ts";
import type { Server } from "../../server/Server.ts";
import { ValueStore } from "../../state/ValueStore.ts";
import { Timers } from "../../timers/Timers.ts";
import type { WalletSession } from "../../wallet/WalletSession.ts";
import type { Pass } from "../../wallet/pass.ts";
import { keptChat } from "../memory/tab.ts";
import { BottomKeeper } from "./BottomKeeper.ts";
import { BoxMemory } from "./BoxMemory.ts";
import { INITIAL } from "./state.ts";
import type { PickButton, TerminalState } from "./state.ts";

export type DeskParts = {
  readonly server: Server;
  readonly wallet: WalletSession;
  readonly tab: DeviceStorage;
  readonly device: DeviceStorage;
};

export type PassWait = {
  readonly promise: Promise<Pass | null>;
  readonly resolve: (pass: Pass | null) => void;
};

export class Desk extends ValueStore<TerminalState> {
  readonly server: Server;
  readonly wallet: WalletSession;
  readonly tab: DeviceStorage;
  readonly device: DeviceStorage;
  readonly bottom: BottomKeeper;
  readonly pickButtons = new Map<PickButton, HTMLButtonElement>();
  readonly chainButtons = new Map<number, HTMLButtonElement>();
  menuButton: HTMLButtonElement | null = null;
  readonly box = new BoxMemory();
  hasFollowed = false;
  timers = new Timers();
  source: EventSource | null = null;
  passWait: PassWait | null = null;
  stopBringing: () => void = () => {};
  isConnecting = false;

  constructor({ server, wallet, tab, device }: DeskParts) {
    const bottom = new BottomKeeper();
    super(INITIAL, (before, after) => {
      if (hasNewEntries(before.conversation, after.conversation)) bottom.beforeGrowing();
      keptChat(tab, before.conversation, after.conversation);
    });
    this.server = server;
    this.wallet = wallet;
    this.tab = tab;
    this.device = device;
    this.bottom = bottom;
  }

  readonly holdMenuButton = (button: HTMLButtonElement | null): void => {
    this.menuButton = button;
  };

  closeStream(): void {
    this.source?.close();
    this.source = null;
  }
}
