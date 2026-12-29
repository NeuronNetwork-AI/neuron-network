import { typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import type { Door } from "./door.ts";
import { AskAnswers, AskPosted, ReadAnswers, ReadPosted, StopAnswers, StopPosted } from "./schemas.ts";

const LONGEST_QUESTION = 1_500_000;
const ASK_CALLS = 30;

export function askerRoutes(door: Door): Feature {
  return async (app) => {
    typed(app).post("/feed/private/ask", {
      schema: { summary: "Leaves a question that was locked on the asker's device, for two of the machines it names to answer", body: AskPosted, response: AskAnswers },
      bodyLimit: LONGEST_QUESTION,
      onRequest: door.costs(ASK_CALLS),
      errorHandler: door.refuse,
    }, async ({ body: { key, locked } }) => {
      door.room.ask(key, locked);
      return { kept: true as const };
    });

    typed(app).post("/feed/private/read", {
      schema: { summary: "What has come in for a question since the last read. Waits up to 20 seconds for something new", body: ReadPosted, response: ReadAnswers },
      onRequest: door.isOpen,
      errorHandler: door.refuse,
    }, async ({ body: { key, from }, raw }) => door.withKey(raw, () => door.room.read(key, from)));

    typed(app).post("/feed/private/stop", {
      schema: { summary: "Stops a question and forgets it", body: StopPosted, response: StopAnswers },
      onRequest: door.isOpen,
      errorHandler: door.refuse,
    }, async ({ body: { key }, raw }) => {
      await door.withKey(raw, async () => door.room.stop(key));
      return { stopped: true as const };
    });
  };
}
