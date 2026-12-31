import { readFileSync } from "node:fs";
import { randomBytes } from "../bytes.ts";
import { MachineProgram } from "../machine-link/program.ts";
import type { PrivateQuestion } from "../question.ts";
import { askProgram } from "./ask-program.ts";
import { writeKnown } from "./known-question.ts";

const USAGE = "node packages/private-question/known/make.ts QUESTIONS.txt PROGRAM [its options] >> known-questions.jsonl";
const SAMPLING = { temp: 0.7, minP: 0.1, repeat: 1.15, repeatWindow: 64 };
const LONGEST_ANSWER = 128;

function questionOf(text: string, model: string): PrivateQuestion {
  const [seed = 0n] = new BigUint64Array(randomBytes(8).buffer);
  return { model, conversation: { kind: "text", turns: [{ from: "user", text }] }, seed, sampling: SAMPLING, longestAnswer: LONGEST_ANSWER, salt: randomBytes(32), requestId: randomBytes(32) };
}

async function make(file: string, command: string, args: readonly string[]): Promise<void> {
  const texts = readFileSync(file, "utf8").split("\n").map((line) => line.trim()).filter(Boolean);
  const program = await MachineProgram.start(command, args);
  try {
    for (const text of texts) console.log(writeKnown(await askProgram(program, questionOf(text, program.listed.model))));
  } finally {
    await program.leave();
  }
}

const [file, command, ...args] = process.argv.slice(2);
if (file === undefined || command === undefined) {
  console.error(USAGE);
  process.exitCode = 2;
} else {
  await make(file, command, args);
}
