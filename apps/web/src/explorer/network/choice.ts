import type { DeviceStorage } from "../../page/deviceStorage.ts";
import { DEVNET, hasCredentials, liveEndpoint } from "./endpoint.ts";
import type { Place } from "./endpoint.ts";

const ENDPOINT_KEY = "neuron-explorer-endpoint";
const TOKEN_KEY = "neuron-explorer-token";

export type Stores = { readonly local: DeviceStorage; readonly session: DeviceStorage };

export type Choice = {
  readonly endpoint: string;
  readonly token: string;
  readonly picked: boolean;
};

function linkedNetwork(place: Place): string {
  const network = new URLSearchParams(place.search).get("network");
  if (network === "live") return liveEndpoint(place);
  return network === "devnet" ? DEVNET : "";
}

export function firstChoice(place: Place, { local, session }: Stores): Choice {
  const chosen = linkedNetwork(place) || session.read(ENDPOINT_KEY) || local.read(ENDPOINT_KEY);
  return {
    endpoint: chosen || liveEndpoint(place),
    token: session.read(TOKEN_KEY) || "",
    picked: Boolean(chosen),
  };
}

function keep(storage: DeviceStorage, key: string, value: string): void {
  if (value) storage.write(key, value);
  else storage.remove(key);
}

export function rememberChoice(endpoint: string, token: string, { local, session }: Stores): void {
  const isPrivate = hasCredentials(endpoint);
  keep(session, ENDPOINT_KEY, isPrivate ? endpoint : "");
  keep(local, ENDPOINT_KEY, isPrivate ? "" : endpoint);
  keep(session, TOKEN_KEY, token);
}
