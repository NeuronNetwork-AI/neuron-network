import { spawnSync } from "node:child_process";
import { addDownload, finish } from "./release.mts";
import type { Gh } from "./release.mts";

const LONGEST_MS = 5 * 60_000;

const gh: Gh = (args, input = "") => {
  const { status, stdout, stderr, error } = spawnSync("gh", args, { encoding: "utf8", input, timeout: LONGEST_MS });
  if (error) throw error;
  if (status !== 0) throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${stderr.trim()}`);
  return stdout;
};

function add(tag: string, folder: string): void {
  const added = addDownload(gh, tag, folder);
  console.log(added.length > 0 ? `Added ${added.join(" and ")}.` : "The release already has this download. Nothing was changed.");
}

function end(tag: string, run: string): void {
  const missing = finish(gh, tag, run);
  if (missing.length === 0) return console.log("Every download is on the release.");
  console.error(`::error::${tag} has no download for ${missing.map(({ said }) => said).join(", ")}.`);
  process.exitCode = 1;
}

const [command, tag, last] = process.argv.slice(2);
if (!tag || !last) throw new Error("Say what to do: add TAG FOLDER, or finish TAG RUN_ADDRESS");
if (command === "add") add(tag, last);
else if (command === "finish") end(tag, last);
else throw new Error(`There is no command ${command}`);
