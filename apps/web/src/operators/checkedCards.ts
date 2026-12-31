import { isRecord } from "../server/records.ts";
import type { Server } from "../server/Server.ts";
import { loadChainModels } from "./chainModels.ts";
import type { ChainModel } from "./chainModels.ts";
import { listIn, numberOr, readable } from "./fields.ts";
import { grouped, listed, shortKey } from "./wording.ts";

const CALL = { path: "/feed/operators/cards", timeoutMs: 10_000 };
const SYSTEMS: Readonly<Record<string, string>> = { linux: "Linux", windows: "Windows" };

type NamedCard = { readonly name: string; readonly driver: string };

export type CheckedCard = {
  readonly system: string;
  readonly cards: readonly NamedCard[];
  readonly model: string;
  readonly passed: number;
  readonly failed: number;
  readonly refused: boolean;
};

export type CheckedCards =
  | {
      readonly kind: "listed";
      readonly cards: readonly CheckedCard[];
      readonly models: readonly ChainModel[];
    }
  | { readonly kind: "loading" | "closed" | "unreachable" };

function parseCard(card: unknown): NamedCard | null {
  if (!isRecord(card)) return null;
  const { name, driver } = card;
  return typeof name === "string" && typeof driver === "string" ? { name, driver } : null;
}

function parseCheckedCard(row: unknown): CheckedCard | null {
  if (!isRecord(row)) return null;
  const { system, model, passed, failed, refused } = row;
  const cards = readable(listIn(row["cards"]), parseCard);
  if (typeof system !== "string" || typeof model !== "string" || cards.length === 0) return null;
  const counts = { passed: numberOr(passed, 0), failed: numberOr(failed, 0) };
  return { system, model, cards, ...counts, refused: refused === true };
}

export async function loadCheckedCards(server: Server): Promise<CheckedCards> {
  try {
    const response = await server.read(CALL);
    if (response.status === 404) return { kind: "closed" };
    const answer: unknown = response.ok ? await response.json() : null;
    if (!isRecord(answer)) return { kind: "unreachable" };
    const cards = readable(listIn(answer["cards"]), parseCheckedCard);
    const models = cards.length > 0 ? await loadChainModels(server) : [];
    return { kind: "listed", cards, models };
  } catch {
    return { kind: "unreachable" };
  }
}

export function cardNames({ cards }: CheckedCard): string {
  return listed(cards.map(({ name }) => name));
}

export function driverText({ system, cards }: CheckedCard): string {
  const drivers = listed([...new Set(cards.map(({ driver }) => driver))].filter(Boolean));
  return [SYSTEMS[system], drivers].filter(Boolean).join(", ");
}

export function modelName({ model }: CheckedCard, models: readonly ChainModel[]): string {
  return models.find(({ address }) => address === model)?.name ?? shortKey(model);
}

const machines = (count: number): string =>
  count === 1 ? "1 machine" : `${grouped(count)} machines`;

export function verdictText({ passed, failed, refused }: CheckedCard): string {
  if (refused) return `Not used: failed on ${machines(failed)}`;
  if (failed === 0) return `Passed on ${machines(passed)}`;
  if (passed === 0) return `Failed on ${machines(failed)}`;
  return `Passed on ${machines(passed)}, failed on ${grouped(failed)}`;
}
