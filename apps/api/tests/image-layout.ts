import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

export const REPO = path.join(import.meta.dirname, "../../..");

export function lastStage(dockerfile: string): string[] {
  const lines = fs.readFileSync(path.join(REPO, dockerfile), "utf8").replaceAll("\\\n", "").split("\n");
  return lines.slice(lines.findLastIndex((line) => line.startsWith("FROM ")));
}

export const argumentsOf = (lines: string[], step: string): string[] => lines.filter((line) => line.startsWith(`${step} `)).map((line) => line.slice(step.length + 1).trim());

function copyOne(from: string, dest: string, at: string): void {
  const intoFolder = dest.endsWith("/") && !fs.statSync(from).isDirectory();
  fs.cpSync(from, intoFolder ? path.join(at, path.basename(from)) : at, { recursive: true });
}

export function runLinkSteps(lines: string[], container: string): void {
  const links = argumentsOf(lines, "RUN").filter((step) => step.includes("ln -s"));
  for (const step of links) execFileSync("sh", ["-ec", step.replaceAll("/src/", `${container}/src/`)], { cwd: path.join(container, "app") });
}

export function copyRepoFiles(lines: string[], container: string): void {
  for (const copy of argumentsOf(lines, "COPY").filter((line) => !line.startsWith("--"))) {
    const sources = copy.split(/\s+/);
    const dest = sources.pop() ?? "";
    const at = path.join(container, path.posix.resolve("/app", dest));
    for (const source of sources) copyOne(path.join(REPO, source), dest, at);
  }
}
