import { typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import type { Door } from "./door.ts";
import { AskAnswers, AskPosted, LockAgainAnswers, ReadAnswers, ReadPosted, StopAnswers, StopPosted } from "./schemas.ts";
import { payFor, tokensIn } from "./tokens.ts";

const LONGEST_QUESTION = 1_500_000;

export function askerRoutes(door: Door): Feature {
  return async (app) => {
    typed(app).post("/feed/private/ask", {
      schema: { summary: "Leaves a question that was locked on the asker's device, for two of the machines it names to answer. Costs 1, 2, 3 or 5 tokens by its size: Authorization: PrivateToken token=\"...\", PrivateToken token=\"...\"", body: AskPosted, response: AskAnswers },
      bodyLimit: LONGEST_QUESTION,
      onRequest: door.takesTokens,
      errorHandler: door.refuse,
    }, async ({ body: { key, locked }, raw }) => {
      const { room, till } = door;
      if (!room.holds(key, locked.fingerprint)) payFor(locked, { till, tokens: tokensIn(raw.headers.authorization) }, () => room.ask(key, locked));
      return { kept: true as const };
    });

    typed(app).post("/feed/private/lock-again", {
      schema: { summary: "Puts the same question in line again under other locks, in the place it had. Only while no machine has begun", body: AskPosted, response: LockAgainAnswers },
      bodyLimit: LONGEST_QUESTION,
      onRequest: door.opensLock,
      errorHandler: door.refuse,
    }, async ({ body: { key, locked } }) => {
      door.room.lockAgain(key, locked);
      return { kept: true as const };
    });

    typed(app).post("/feed/private/read", {
      schema: { summary: "What has come in for a question since the last read. Waits up to 20 seconds for something new", body: ReadPosted, response: ReadAnswers },
      onRequest: door.isOpen,
      errorHandler: door.refuse,
    }, async ({ body: { key, from } }) => door.room.read(key, from));

    typed(app).post("/feed/private/stop", {
      schema: { summary: "Stops a question and forgets it", body: StopPosted, response: StopAnswers },
      onRequest: door.isOpen,
      errorHandler: door.refuse,
    }, async ({ body: { key } }) => {
      door.room.stop(key);
      return { stopped: true as const };
    });
  };
}
