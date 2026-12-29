import type { DeviceStorage } from "../page/deviceStorage.ts";
import type { Server } from "../server/Server.ts";
import { usablePass } from "../wallet/pass.ts";
import type { Pass } from "../wallet/pass.ts";

const PASS_KEY = "neuron.machines.pass";
const TIMEOUT_MS = 10_000;

export type PassKeeper = {
  readonly server: Server;
  readonly device: DeviceStorage;
};

export function keepMachinesPass({ device }: PassKeeper, pass: Pass): void {
  device.write(PASS_KEY, JSON.stringify(pass));
}

export function dropMachinesPass({ device }: PassKeeper): void {
  device.remove(PASS_KEY);
}

export function readMachinesPass({ device }: PassKeeper, wallet: string): string | null {
  const kept = usablePass(device.read(PASS_KEY), Date.now());
  return kept?.wallet === wallet ? kept.pass : null;
}

export function endMachinesSignIn(keeper: PassKeeper): void {
  const kept = usablePass(keeper.device.read(PASS_KEY), Date.now());
  if (!kept) return;
  dropMachinesPass(keeper);
  const call = { path: "/feed/operators/sign-out", timeoutMs: TIMEOUT_MS };
  keeper.server.send(call, { pass: kept.pass }).catch(() => undefined);
}
