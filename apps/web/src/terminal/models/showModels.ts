import type { Desk } from "../desk/Desk.ts";
import { MODEL_KEY } from "../memory/keys.ts";
import { renderWallet } from "../holder/passes.ts";
import { pickedFrom } from "./choice.ts";
import type { Model } from "./model.ts";

export function showModels(desk: Desk, models: readonly Model[]): void {
  const fromAddress = new URLSearchParams(location.search).get("model");
  const wanted = desk.state().picked || fromAddress || desk.tab.read(MODEL_KEY);
  desk.change({ models, picked: pickedFrom(models, wanted) });
  renderWallet(desk);
}
