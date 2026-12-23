import type { Model } from "../../models/model.ts";
import { ruleWords } from "../../models/rule.ts";

export const titleOf = (model: Model | null) =>
  model ? `Talk to ${model.name}` : "Connect a wallet";

export function ledeOf(model: Model | null, now: number): string {
  if (!model) return "Connect a Solana wallet and approve one message.";
  return `${model.name} costs nothing to use. ${ruleWords(model, now)} Connect yours and approve one message, and the terminal checks what it holds.`;
}
