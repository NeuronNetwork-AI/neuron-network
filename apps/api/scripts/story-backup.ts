import { checkLog } from "../append-log/index.ts";
import { bringUpToDate, checkedWithServer, stopWith, tellProblems } from "./backup.ts";
import { counted } from "./counted.ts";
import { fileOption, isCommand } from "./options.ts";

const OUT = fileOption("out", ".config/neuron/story-backup/story.jsonl");

async function main(): Promise<void> {
  if (!(await bringUpToDate({ route: "/feed/story", header: "story", out: OUT, log: "record", of: "the story" }))) return;
  const { problems, lines, first, last, passes, fingerprint } = await checkedWithServer(checkLog(OUT), (info) => info.record);
  console.log(`${counted(lines, "line")}${lines ? ` (turns ${first} to ${last})` : ""} and ${counted(passes, "passed turn")}; every entry ${problems.length ? "did NOT check out" : "follows the one before it"}`);
  console.log(fingerprint);
  tellProblems(problems);
}

if (isCommand(import.meta.filename)) main().catch(stopWith);
