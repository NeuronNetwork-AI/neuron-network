import type { PrivateRelay, SignedBy } from "../../../packages/private-question/relay/index.ts";
import type { Boxes } from "./boxes.ts";
import type { Courier } from "./courier.ts";
import type { Due } from "./due.ts";
import type { Ending, Hearing, Writing } from "./hearing.ts";
import type { Debt, Owed } from "./owed.ts";

const LARGEST_ANSWER = 16 * 1024 * 1024;
const SECOND_MS = 1000;

type Ways = { readonly relay: PrivateRelay; readonly boxes: Boxes; readonly owed: Owed; readonly courier: Courier; readonly due: Due };

export class Asked implements Hearing {
  readonly #ways: Ways;

  constructor(ways: Ways) {
    this.#ways = ways;
  }

  wrote({ machine, question }: Debt, writing: Writing): void {
    const { boxes } = this.#ways;
    const written = boxes.about(question)?.bytesFrom(machine) ?? 0;
    if (written > LARGEST_ANSWER) return this.late({ machine, question });
    if (writing.tell === "started") boxes.tell(question, { tell: "started", machine, nonce: writing.nonce });
    else boxes.tell(question, { tell: "piece", machine, piece: writing.piece });
  }

  ended({ machine, question }: Debt, how: Ending): void {
    const { relay, owed, courier, due } = this.#ways;
    owed.settle({ machine, question });
    if (how === "refused") due.refused(machine);
    courier.follow(relay[how](question, machine, Math.floor(Date.now() / SECOND_MS)));
    courier.free(machine);
  }

  async signed({ machine, question }: Debt, attempt: number, signed: SignedBy): Promise<void> {
    const { relay, owed, courier } = this.#ways;
    owed.settle({ machine, question });
    courier.follow(await relay.signed({ question, attempt, signed }));
  }

  late({ machine, question }: Debt): void {
    const { relay, owed, courier } = this.#ways;
    owed.settle({ machine, question });
    courier.follow(relay.late(question, machine));
  }
}
