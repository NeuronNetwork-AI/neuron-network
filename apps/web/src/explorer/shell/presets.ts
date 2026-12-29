import { DEVNET, LOCAL_ROLLUP, LOCAL_VALIDATOR } from "../network/endpoint.ts";
import type { Network } from "../session/board.ts";

export const PRESETS = [
  [LOCAL_ROLLUP, "Neuron Network on this computer (127.0.0.1:8999)"],
  [LOCAL_VALIDATOR, "Solana validator on this computer (127.0.0.1:8899)"],
  ["custom", "Another RPC address…"],
] as const;

export type FormValues = {
  readonly preset: string;
  readonly url: string;
  readonly isCustom: boolean;
};

export function formValues(network: Network | null): FormValues {
  const first = LOCAL_ROLLUP;
  if (!network) return { preset: first, url: "", isCustom: false };
  const { endpoint, live } = network;
  const isPreset = PRESETS.some(([value]) => value === endpoint);
  const isCustom = !isPreset && endpoint !== live && endpoint !== DEVNET;
  const other = isCustom ? "custom" : first;
  return { preset: isPreset ? endpoint : other, url: isCustom ? endpoint : "", isCustom };
}
