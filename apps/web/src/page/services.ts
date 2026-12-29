import { createContext, useContext } from "react";
import type { RestartWatch } from "../server/RestartWatch.ts";
import type { Server } from "../server/Server.ts";
import type { DeviceStorage } from "./deviceStorage.ts";
import type { WalletSession } from "../wallet/WalletSession.ts";

export type PageServices = {
  readonly server: Server;
  readonly restarts: RestartWatch;
  readonly wallet: WalletSession;
  readonly device: DeviceStorage;
};

export const ServicesContext = createContext<PageServices | null>(null);

export function useServices(): PageServices {
  const services = useContext(ServicesContext);
  if (!services) throw new Error("this component is drawn outside a page");
  return services;
}
