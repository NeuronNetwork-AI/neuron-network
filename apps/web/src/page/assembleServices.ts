import { RestartWatch } from "../server/RestartWatch.ts";
import { Server } from "../server/Server.ts";
import { countVisit } from "../wallet/countVisit.ts";
import { listenForWallets } from "../wallet/listenForWallets.ts";
import { WalletMemory } from "../wallet/WalletMemory.ts";
import { WalletSession } from "../wallet/WalletSession.ts";
import { deviceStorage } from "./deviceStorage.ts";
import type { DeviceStorage } from "./deviceStorage.ts";
import type { PageServices } from "./services.ts";

const EMPTY_STORAGE: DeviceStorage = {
  read: () => null,
  write: () => undefined,
  remove: () => undefined,
};

export function browserServices(): PageServices {
  const restarts = new RestartWatch();
  return {
    restarts,
    server: new Server(location.hostname, restarts),
    wallet: new WalletSession({
      memory: new WalletMemory(deviceStorage(() => localStorage)),
      findChoices: listenForWallets(),
      onConnected: () => countVisit("wallet"),
    }),
  };
}

export function prerenderServices(): PageServices {
  const restarts = new RestartWatch();
  return {
    restarts,
    server: new Server("", restarts),
    wallet: new WalletSession({
      memory: new WalletMemory(EMPTY_STORAGE),
      findChoices: () => [],
      onConnected: () => undefined,
    }),
  };
}
