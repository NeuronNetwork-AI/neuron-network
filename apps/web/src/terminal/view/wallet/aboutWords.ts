import type { Model } from "../../models/model.ts";
import { ruleWords } from "../../models/rule.ts";

const NO_LARGER_MODEL = "None of the models running now needs a wallet.";
const WHO = "NEURON holders can talk to our larger models at no cost.";
const EACH_ASKS = "The model list says what each one asks of your wallet.";

export function ledeOf(models: readonly Model[], now: number): string {
  const rules = new Set(
    models.filter((model) => model.isHeld).map((model) => ruleWords(model, now)),
  );
  const [rule] = rules;
  if (rule === undefined) return NO_LARGER_MODEL;
  return `${WHO} ${rules.size === 1 ? rule : EACH_ASKS}`;
}
