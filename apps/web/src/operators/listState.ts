import type { Server } from "../server/Server.ts";
import { loadChainModels } from "./chainModels.ts";
import type { ChainModel } from "./chainModels.ts";
import { loadOperatorList } from "./operatorList.ts";
import type { OperatorList, OperatorListAnswer } from "./operatorList.ts";

export type Listed = {
  readonly kind: "listed";
  readonly list: OperatorList;
  readonly models: readonly ChainModel[];
};

export type ListState =
  | Listed
  | { readonly kind: "loading" | "retrying" | "not-collected" | "unreachable" };

function needsNames({ checkers, writers }: OperatorList): boolean {
  const runsAnswers = checkers.some(({ answers }) => answers !== null && answers.mode !== "none");
  return runsAnswers || writers.some(({ models }) => models.length > 0);
}

export async function loadListing(
  server: Server,
  known: readonly ChainModel[],
): Promise<Listed | Exclude<OperatorListAnswer, { kind: "listed" }>> {
  const answer = await loadOperatorList(server);
  if (answer.kind !== "listed") return answer;
  const mustAsk = known.length === 0 && needsNames(answer.list);
  return { ...answer, models: mustAsk ? await loadChainModels(server) : known };
}

export function afterAnswer(shown: ListState, answer: ListState): ListState {
  return shown.kind === "listed" && answer.kind !== "listed" ? shown : answer;
}
