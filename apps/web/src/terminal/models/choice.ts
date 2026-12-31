import type { Model } from "./model.ts";

export function chosenModel(models: readonly Model[], picked: string | null): Model | null {
  return models.find((model) => model.id === picked) ?? models[0] ?? null;
}

export function pickedFrom(models: readonly Model[], wanted: string | null): string | null {
  return models.some((model) => model.id === wanted) ? wanted : (models[0]?.id ?? null);
}

export function nameOf(models: readonly Model[], id: string | null, fallback: string): string {
  return models.find((model) => model.id === id)?.name || fallback;
}

export const heldModel = (models: readonly Model[]) => models.find((model) => model.isHeld) ?? null;

export const openModel = (models: readonly Model[]) =>
  models.find((model) => !model.isHeld) ?? null;
