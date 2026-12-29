import { fromBase64, toBase64 } from "../../../packages/private-question/relay/index.ts";
import { typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import type { Door } from "./door.ts";
import { Nothing, TillAnswers, TokensAnswers, TokensPosted } from "./schemas.ts";

const FIVE_TOKENS_CALLS = 150;

export function tokenRoutes(door: Door): Feature {
  return async (app) => {
    typed(app).post("/feed/private/till", {
      schema: { summary: "The key this site signs tokens with today", body: Nothing, response: TillAnswers },
      onRequest: door.isOpen,
      errorHandler: door.refuse,
    }, async () => ({ key: toBase64(door.till.key) }));

    typed(app).post("/feed/private/tokens", {
      schema: { summary: "Signs five tokens that were blinded on the asker's device. One pays for one question, and the site can't tell which device got it", body: TokensPosted, response: TokensAnswers },
      onRequest: door.costs(FIVE_TOKENS_CALLS),
      errorHandler: door.refuse,
    }, async ({ body: { request } }) => ({ response: toBase64(await door.till.sign(fromBase64(request))) }));
  };
}
