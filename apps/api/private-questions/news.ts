import { fromBase64 } from "../../../packages/private-question/relay/index.ts";
import type { Asked } from "./asked.ts";
import type { Hearing } from "./hearing.ts";
import type { Debt, Owed } from "./owed.ts";
import type { FromMachine } from "./schemas.ts";
import type { Tester } from "./tester.ts";

const BETWEEN_PIECES_MS = 10_000;

type Signing = Extract<FromMachine, { tell: "signed" }>;

const signedBy = (machine: string, { statement: { question, answer, rest }, signature }: Signing) => ({
  machine,
  statement: { question: fromBase64(question), answer: fromBase64(answer), rest: fromBase64(rest) },
  signature: fromBase64(signature),
});

export class News {
  readonly #owed: Owed;
  readonly #tester: Tester;
  readonly #asked: Asked;

  constructor(owed: Owed, tester: Tester, asked: Asked) {
    [this.#owed, this.#tester, this.#asked] = [owed, tester, asked];
  }

  late(debt: Debt): void {
    this.#hearing(debt).late(debt);
  }

  async hear(machine: string, tell: FromMachine): Promise<void> {
    const debt = { machine, question: tell.question };
    const owed = this.#owed.whatOwes(debt);
    if (owed === null) return;
    const hearing = this.#hearing(debt);
    const isWriting = (tell.tell === "started" && owed.tell === "start") || (tell.tell === "piece" && owed.tell === "piece");
    if (isWriting) {
      this.#owed.expect(debt, { tell: "piece" }, Date.now() + BETWEEN_PIECES_MS);
      return hearing.wrote(debt, tell);
    }
    if (tell.tell === "written" && owed.tell === "piece") return hearing.ended(debt, "written");
    if (tell.tell === "refused" && owed.tell !== "signature") return hearing.ended(debt, "refused");
    if (tell.tell !== "signed" || owed.tell !== "signature") return hearing.late(debt);
    if (tell.attempt === owed.attempt) await hearing.signed(debt, tell.attempt, signedBy(machine, tell));
  }

  #hearing(debt: Debt): Hearing {
    return this.#tester.isAbout(debt) ? this.#tester : this.#asked;
  }
}
