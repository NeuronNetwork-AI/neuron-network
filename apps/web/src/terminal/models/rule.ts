import { dollars } from "../words.ts";
import type { Model } from "./model.ts";

const ONLY_HOLD = "Your wallet only has to hold NEURON.";

function when(iso: string): string {
  const said = new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });
  return `${said} UTC`;
}

export function ruleWords({ minUsd, minFrom }: Model, now: number): string {
  if (!minUsd) return ONLY_HOLD;
  const keep = `${dollars(minUsd)} of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops.`;
  if (!minFrom || Date.parse(minFrom) <= now) return `Hold ${keep}`;
  return `${ONLY_HOLD} From ${when(minFrom)}, hold ${keep}`;
}

export function aboutOf(model: Model, now: number): string {
  if (!model.isHeld) return model.line;
  return `${model.line} It costs nothing to use. ${ruleWords(model, now)}`;
}
