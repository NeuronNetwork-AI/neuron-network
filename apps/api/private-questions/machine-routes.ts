import { fromBase64 } from "../../../packages/private-question/relay/index.ts";
import { typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import type { Door } from "./door.ts";
import { JoinAnswers, JoinPosted, TurnAnswers, TurnPosted } from "./schemas.ts";

const LONGEST_TURN = 65_536;
const JOIN_CALLS = 5;

export function machineRoutes(door: Door): Feature {
  return async (app) => {
    typed(app).post("/feed/private/machine/join", {
      schema: { summary: "A machine that answers private questions says it is here, signed with its own key", body: JoinPosted, response: JoinAnswers },
      onRequest: door.costs(JOIN_CALLS),
      errorHandler: door.refuse,
    }, async ({ body: { machine, at, signature } }) => ({ pass: door.room.join({ machine, at, signature: fromBase64(signature) }) }));

    typed(app).post("/feed/private/machine/turn", {
      schema: { summary: "What the machine did since its last turn, answered with what it does next. Waits up to 20 seconds when there is nothing to do. The same turn sent again gets the same answer", body: TurnPosted, response: TurnAnswers },
      bodyLimit: LONGEST_TURN,
      onRequest: door.isOpen,
      errorHandler: door.refuse,
    }, async ({ body, raw }) => ({ orders: await door.withSecret(raw, () => door.room.exchange(body)) }));
  };
}
