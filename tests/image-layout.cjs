"use strict";

const fs = require("fs");
const path = require("path");

const REPO = path.join(__dirname, "..");

function lastStage(dockerfile) {
  const lines = fs.readFileSync(path.join(REPO, dockerfile), "utf8").replaceAll("\\\n", "").split("\n");
  return lines.slice(lines.findLastIndex((line) => line.startsWith("FROM ")));
}

const argumentsOf = (lines, step) => lines.filter((line) => line.startsWith(`${step} `)).map((line) => line.slice(step.length + 1).trim());

function copyOne(from, dest, at) {
  const intoFolder = dest.endsWith("/") && !fs.statSync(from).isDirectory();
  fs.cpSync(from, intoFolder ? path.join(at, path.basename(from)) : at, { recursive: true });
}

function copyRepoFiles(lines, container) {
  for (const copy of argumentsOf(lines, "COPY").filter((line) => !line.startsWith("--"))) {
    const sources = copy.split(/\s+/);
    const dest = sources.pop();
    const at = path.join(container, path.posix.resolve("/app", dest));
    for (const source of sources) copyOne(path.join(REPO, source), dest, at);
  }
}

module.exports = { REPO, lastStage, argumentsOf, copyRepoFiles };
