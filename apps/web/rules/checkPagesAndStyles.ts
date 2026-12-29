import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { SOURCE } from "../build/places.ts";
import { problemsIn } from "./pageAndStyleRules.ts";
import type { CheckedKind } from "./pageAndStyleRules.ts";
import { rawValuesIn } from "./tokenRules.ts";

const TOKENS = "styles/tokens/";

function problemsOfKind(kind: CheckedKind): string[] {
  return globSync(`**/*${kind}`, { cwd: SOURCE }).flatMap((file) =>
    problemsIn(kind, readFileSync(path.join(SOURCE, file), "utf8")).map(
      (problem) => `src/${file} ${problem}`,
    ),
  );
}

function valuesOutsideTokens(): string[] {
  return globSync("**/*.css", { cwd: SOURCE })
    .filter((file) => !file.startsWith(TOKENS))
    .flatMap((file) =>
      rawValuesIn(readFileSync(path.join(SOURCE, file), "utf8")).map(
        (problem) => `src/${file} ${problem}`,
      ),
    );
}

const problems = [...problemsOfKind(".css"), ...problemsOfKind(".html"), ...valuesOutsideTokens()];
problems.forEach((problem) => console.error(problem));
process.exitCode = problems.length > 0 ? 1 : 0;
