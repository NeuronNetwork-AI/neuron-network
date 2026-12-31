import { randomInt } from "node:crypto";
import { Trial } from "../../../packages/private-question/known/index.ts";
import type { PrivateFolder } from "./folder.ts";
import type { StartTrial } from "./tester.ts";

export function trialsFrom({ machines, known }: Pick<PrivateFolder, "machines" | "known">): StartTrial {
  const byId = new Map(machines.map((machine) => [machine.id, machine]));
  return async (id) => {
    const machine = byId.get(id);
    const questions = known.get(machine?.model ?? "") ?? [];
    const question = questions[randomInt(Math.max(questions.length, 1))];
    if (machine === undefined || question === undefined) throw new Error(`no known question for ${id}`);
    return Trial.of(machine, question, machines.filter(({ model }) => model === machine.model));
  };
}
