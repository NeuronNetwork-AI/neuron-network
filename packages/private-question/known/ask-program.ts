import type { Bytes } from "../bytes.ts";
import { fromBase64 } from "../bytes.ts";
import type { AnswerKeys } from "../device.ts";
import { lockQuestion, readerFor } from "../device.ts";
import type { ApprovedMachine } from "../group.ts";
import { SMALLEST_GROUP } from "../group.ts";
import { GrowingBytes } from "../growing-bytes.ts";
import type { MachineProgram, News } from "../machine-link/program.ts";
import { makeMachineKeys } from "../machine.ts";
import type { PrivateQuestion } from "../question.ts";
import type { WholeAnswer } from "../receipt/index.ts";
import type { KnownQuestion } from "./known-question.ts";

const NAME = "known";

type Program = Pick<MachineProgram, "listed" | "listen" | "send" | "left">;

const madeUp = async (_: unknown, at: number): Promise<ApprovedMachine> => ({ id: `made up ${at}`, key: (await makeMachineKeys()).publicKey });

function writtenBy(program: Program): Promise<News[]> {
  const heard: News[] = [];
  return new Promise((resolve, reject) => {
    void program.left.then(() => reject(new Error("the program ended before it had answered")));
    program.listen((news) => {
      heard.push(news);
      if (news.tell === "written") resolve(heard);
      if (news.tell === "refused") reject(new Error("the program can't answer this question"));
    });
  });
}

async function openAnswer(answerKeys: AnswerKeys, machine: string, heard: readonly News[]): Promise<WholeAnswer> {
  const [nonce] = heard.flatMap((news): Bytes[] => (news.tell === "started" ? [fromBase64(news.nonce)] : []));
  if (nonce === undefined) throw new Error("the program never started this answer");
  const reader = await readerFor(answerKeys, { machine, nonce });
  const words = new GrowingBytes();
  for (const news of heard) if (news.tell === "piece") words.append(await reader.read(fromBase64(news.piece)));
  if (reader.closing === null) throw new Error("the program's answer has no end");
  return { words: words.copy(), ...reader.closing };
}

export async function askProgram(program: Program, question: PrivateQuestion): Promise<KnownQuestion> {
  const { machine, lockKey } = program.listed;
  const others = await Promise.all(Array.from({ length: SMALLEST_GROUP - 1 }, madeUp));
  const { locked, answerKeys } = await lockQuestion(question, [{ id: machine, key: fromBase64(lockKey) }, ...others]);
  const written = writtenBy(program);
  program.send({ do: "answer", question: NAME, locked: JSON.stringify(locked) });
  return { question, answer: await openAnswer(answerKeys, machine, await written) };
}
