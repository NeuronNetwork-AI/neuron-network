import { counted } from "../words/counted.ts";
import type { ChainModel } from "./chainModels.ts";
import type { Answers } from "./checker.ts";
import { grouped, listed, shortKey } from "./wording.ts";

export function answersText(answers: Answers | null): string | null {
  if (!answers) return null;
  if (!("mode" in answers)) {
    return answers.checked ? "checked every answer" : "took answers as recorded";
  }
  const { mode, seen, run } = answers;
  if (mode === "none") return "took answers as recorded";
  if (run === 0) return "checked no answers yet";
  if (run >= seen) return "checked every answer";
  return `checked 1 in ${grouped(Math.round(seen / run))} answers`;
}

function recordedIn(answers: Answers | null): readonly string[] {
  return answers && "mode" in answers ? answers.recorded : [];
}

export function recordedText(
  answers: Answers | null,
  models: readonly ChainModel[],
): string | null {
  const recorded = recordedIn(answers);
  if (recorded.length === 0) return null;
  const nameOf = (address: string) =>
    models.find((model) => model.address === address)?.name ?? shortKey(address);
  return `takes ${listed(recorded.map(nameOf))} answers as recorded`;
}

function checkedToo(took: string, recorded: readonly string[], models: readonly ChainModel[]) {
  const checks = models.filter((model) => !recorded.includes(model.address));
  if (checks.length === 0) return took;
  return `checks ${listed(checks.map((model) => model.name))} answers, ${took}`;
}

export function modelsText(answers: Answers | null, models: readonly ChainModel[]): string | null {
  const taken = answers && "mode" in answers ? answers.taken : 0;
  const took = recordedText(answers, models);
  if (!took) {
    return taken ? `took ${counted(taken, "answer")} as recorded before, for want of memory` : null;
  }
  const said = checkedToo(took, recordedIn(answers), models);
  return taken ? `${said} (${counted(taken, "answer")} so far)` : said;
}
