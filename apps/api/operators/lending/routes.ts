import type { FastifyRequest } from "fastify";
import { typed } from "../../contract/index.ts";
import type { Feature } from "../../contract/index.ts";
import { clientOf } from "../../http/index.ts";
import type { Allowed } from "../../http/index.ts";
import { LinkAnswers, LinkAsked, MineAnswers, MineAsked, StatusAnswers, StatusAsked } from "../schemas.ts";
import { READ_CALLS, TOO_MANY } from "../too-many.ts";
import { isAddress } from "./address.ts";
import type { Lending } from "./lending.ts";
import { joinStatus } from "./machines.ts";
import { wordsOf } from "./node-files.ts";

const NO_JOINING = { error: "lane", message: "This chain doesn't take requests to join." } as const;
const NO_LENDING = { error: "lend", message: "Lending a graphics card isn't open here." } as const;
const NOT_A_MACHINE = { error: "key", message: "That isn't a machine's address." } as const;
const NOT_A_WALLET = { error: "wallet", message: "That isn't a Solana wallet address." } as const;
const CANT_LIST = { error: "read", message: "The machines couldn't be listed just now." } as const;

export type LendingLists = { dataDir: string; first: string[]; chances: number };
export type OpenLending = Pick<Lending, "prepareLink" | "mine">;
type LendingParts = { allowed: Allowed; lists: LendingLists | null; lending: OpenLending | null; log: (line: string) => void };

const queryOf = ({ raw }: FastifyRequest): URLSearchParams => new URL(raw.url ?? "", "http://x").searchParams;

export function lendingRoutes({ allowed, lists, lending, log }: LendingParts): Feature {
  return async (app) => {
    typed(app).get("/feed/operators/status", { schema: { summary: "Whether a machine that asked to join is let in", querystring: StatusAsked, response: StatusAnswers } }, async (request, reply) => {
      if (!lists) return reply.code(404).send(NO_JOINING);
      if (!allowed(clientOf(request.raw), READ_CALLS)) return reply.code(429).send(TOO_MANY);
      const key = queryOf(request).get("key");
      if (!isAddress(key)) return reply.code(400).send(NOT_A_MACHINE);
      return { state: joinStatus(lists.dataDir, lists.first, key, Date.now() / 1000, log) };
    });

    typed(app).get("/feed/operators/link", { schema: { summary: "The words a wallet signs to link a machine to it", querystring: LinkAsked, response: LinkAnswers } }, async (request, reply) => {
      if (!lending) return reply.code(404).send(NO_LENDING);
      if (!allowed(clientOf(request.raw), READ_CALLS)) return reply.code(429).send(TOO_MANY);
      const asked = queryOf(request);
      try {
        return lending.prepareLink({ wallet: asked.get("wallet") ?? "", machine: asked.get("machine") ?? "" });
      } catch (e) {
        return reply.code(400).send({ error: "address", message: wordsOf(e) });
      }
    });

    typed(app).get("/feed/operators/mine", { schema: { summary: "A wallet's machines and where each stands", querystring: MineAsked, response: MineAnswers } }, async (request, reply) => {
      if (!lending) return reply.code(404).send(NO_LENDING);
      if (!allowed(clientOf(request.raw), READ_CALLS)) return reply.code(429).send(TOO_MANY);
      const wallet = queryOf(request).get("wallet");
      if (!isAddress(wallet)) return reply.code(400).send(NOT_A_WALLET);
      try {
        return { machines: await lending.mine(wallet) };
      } catch (e) {
        log(`lending: a wallet's machines can't be read (${wordsOf(e)})`);
        return reply.code(500).send(CANT_LIST);
      }
    });
  };
}
