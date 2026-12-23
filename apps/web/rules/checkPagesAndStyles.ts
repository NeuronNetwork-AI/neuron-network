import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { SOURCE } from "../build/places.ts";
import { problemsIn } from "./pageAndStyleRules.ts";
import type { CheckedKind } from "./pageAndStyleRules.ts";

function problemsOfKind(kind: CheckedKind): string[] {
  return globSync(`**/*${kind}`, { cwd: SOURCE }).flatMap((file) =>
    problemsIn(kind, readFileSync(path.join(SOURCE, file), "utf8")).map(
      (problem) => `src/${file} ${problem}`,
    ),
  );
}

const problems = [...problemsOfKind(".css"), ...problemsOfKind(".html")];
problems.forEach((problem) => console.error(problem));
process.exitCode = problems.length > 0 ? 1 : 0;
