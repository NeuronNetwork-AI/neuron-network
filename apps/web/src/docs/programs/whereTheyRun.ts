import type { ProgramFacts } from "./programs.ts";

const COUNT_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight"];

export type WhereTheyRun = {
  readonly count: string;
  readonly onDevnet: readonly string[];
  readonly notDeployed: readonly string[];
};

export function whereTheyRun(programs: readonly ProgramFacts[]): WhereTheyRun {
  const titlesOf = (devnet: boolean) =>
    programs.filter((program) => program.devnet === devnet).map((program) => program.title);
  return {
    count: COUNT_WORDS[programs.length] ?? String(programs.length),
    onDevnet: titlesOf(true),
    notDeployed: titlesOf(false),
  };
}
