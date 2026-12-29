import { found } from "../../../tests/shared/found.ts";
import type { Bytes } from "../bytes.ts";
import { lockQuestion, makeMachineKeys, openQuestion } from "../index.ts";
import type { AnswerKeys, ApprovedMachine, LockedQuestion, MachineKeys, PrivateQuestion } from "../index.ts";

export type Machine = ApprovedMachine & { readonly keys: MachineKeys };

export async function makeMachines(count: number): Promise<Machine[]> {
  return Promise.all(
    Array.from({ length: count }, async (_, at) => {
      const { keys, publicKey } = await makeMachineKeys();
      return { id: `machine-${at}`, key: publicKey, keys };
    }),
  );
}

export function aQuestion(changes: Partial<PrivateQuestion> = {}): PrivateQuestion {
  return {
    model: "ab".repeat(32),
    conversation: {
      kind: "text",
      turns: [
        { from: "user", text: "Is the rash on my arm serious?" },
        { from: "model", text: "Tell me more." },
        { from: "user", text: "Ça gratte 🙂" },
      ],
    },
    seed: 18446744073709551615n,
    sampling: { temp: 0.7, minP: 0.1, repeat: 1.15, repeatWindow: 64 },
    longestAnswer: 512,
    salt: new Uint8Array(32).fill(7),
    requestId: new Uint8Array(32).fill(9),
    ...changes,
  };
}

export type Asked = { machines: Machine[]; locked: LockedQuestion; sent: Bytes; answerKeys: AnswerKeys };

export async function ask(question = aQuestion()): Promise<Asked> {
  const machines = await makeMachines(8);
  return { machines, ...(await lockQuestion(question, machines)) };
}

export function openAs(machines: readonly Machine[], at: number, locked: unknown): Promise<{ question: PrivateQuestion; answerKey: Bytes }> {
  const machine = found(machines[at]);
  return openQuestion(locked, machine.id, machine.keys);
}

export const refusedAs = (refusal: string) => ({ name: "PrivateQuestionError", refusal });
