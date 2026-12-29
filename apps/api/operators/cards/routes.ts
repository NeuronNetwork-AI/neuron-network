import { typed } from "../../contract/index.ts";
import type { Feature } from "../../contract/index.ts";
import type { Allowed } from "../../http/index.ts";
import { slowDown } from "../lending/slow-down.ts";
import type { LendingLists } from "../lending/routes.ts";
import { CardsAnswers } from "../schemas.ts";
import { READ_CALLS } from "../too-many.ts";
import { cardList } from "./card-list.ts";

const NO_LENDING = { error: "lend", message: "Lending a graphics card isn't open here." } as const;

export function cardsRoute({ allowed, lists }: { allowed: Allowed; lists: LendingLists | null }): Feature {
  const listed = lists ? cardList(lists.dataDir) : null;
  return async (app) => {
    typed(app).get("/feed/operators/cards", {
      schema: { summary: "Which graphics cards and drivers passed the card check with which model, as operators' machines say", response: CardsAnswers },
      onRequest: async (request, reply) => (listed ? slowDown(allowed, READ_CALLS)(request, reply) : reply.code(404).send(NO_LENDING)),
    }, async (_request, reply) => (listed ? { cards: listed() } : reply.code(404).send(NO_LENDING)));
  };
}
