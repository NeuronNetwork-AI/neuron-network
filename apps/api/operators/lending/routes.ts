import type { FastifyRequest } from "fastify";
import { documented, typed } from "../../contract/index.ts";
import type { Feature } from "../../contract/index.ts";
import type { Allowed } from "../../http/index.ts";
import { refuseSignIn, type WalletSignIn } from "../../wallet-gate/index.ts";
import { LinkAnswers, LinkPosted, MineAnswers, PassPosted, StatusAnswers, StatusAsked } from "../schemas.ts";
import { READ_CALLS } from "../too-many.ts";
import type { Versions } from "../versions/machine-versions.ts";
import { isAddress } from "./address.ts";
import type { Lending } from "./lending.ts";
import { joinStatus } from "./machines.ts";
import { wordsOf } from "./node-files.ts";
import { signInRoutes } from "./sign-in-routes.ts";
import { slowDown } from "./slow-down.ts";

const NO_JOINING = { error: "lane", message: "This chain doesn't take requests to join." } as const;
const NO_LENDING = { error: "lend", message: "Lending a graphics card isn't open here." } as const;
const NOT_A_MACHINE = { error: "key", message: "That isn't a machine's address." } as const;
const SIGN_IN_FIRST = { error: "sign-in", message: "Sign in with your wallet to see its machines." } as const;
const CANT_LIST = { error: "read", message: "The machines couldn't be listed just now." } as const;
const LENDING_PATHS = ["link", "mine", "sign-in", "sign-out"].map((name) => `/feed/operators/${name}`);

export type LendingLists = { dataDir: string; first: string[]; chances: number };
export type OpenLending = Pick<Lending, "prepareLink" | "mine"> & { signIns: Pick<WalletSignIn, "prepare" | "signIn" | "walletOf" | "signOut"> };
type LendingParts = { allowed: Allowed; lists: LendingLists | null; lending: OpenLending | null; versions: () => Promise<Versions>; checkers: () => ReadonlySet<string>; log: (line: string) => void };
export type OpenLendingParts = Pick<LendingParts, "allowed" | "log"> & { lending: OpenLending };
type MachineParts = OpenLendingParts & Pick<LendingParts, "versions" | "checkers">;

const queryOf = ({ raw }: FastifyRequest): URLSearchParams => new URL(raw.url ?? "", "http://x").searchParams;
const textIn = (value: unknown): string => (typeof value === "string" ? value : "");

function joiningRoute({ allowed, lists, log }: LendingParts): Feature {
  return async (app) => {
    typed(app).get("/feed/operators/status", {
      schema: { summary: "Whether a machine that asked to join is let in", querystring: StatusAsked, response: StatusAnswers },
      onRequest: async (request, reply) => (lists ? slowDown(allowed, READ_CALLS)(request, reply) : reply.code(404).send(NO_JOINING)),
    }, async (request, reply) => {
      if (!lists) return reply.code(404).send(NO_JOINING);
      const key = queryOf(request).get("key");
      if (!isAddress(key)) return reply.code(400).send(NOT_A_MACHINE);
      return { state: joinStatus({ ...lists, key, log }) };
    });
  };
}

function machineRoutes({ allowed, lending, versions, checkers, log }: MachineParts): Feature {
  return async (app) => {
    typed(app).post("/feed/operators/link", {
      schema: { summary: "The words a wallet signs to link a machine to it", body: documented(LinkPosted), response: LinkAnswers },
      onRequest: slowDown(allowed, READ_CALLS),
      errorHandler: (error, _request, reply) => refuseSignIn(error, reply),
    }, async ({ body }, reply) => {
      try {
        return lending.prepareLink({ wallet: textIn(body["wallet"]), machine: textIn(body["machine"]) });
      } catch (e) {
        return reply.code(400).send({ error: "address" as const, message: wordsOf(e) });
      }
    });

    typed(app).post("/feed/operators/mine", {
      schema: { summary: "The machines of the wallet that signed in, and where each stands", body: documented(PassPosted), response: MineAnswers },
      onRequest: slowDown(allowed, READ_CALLS),
      errorHandler: (error, _request, reply) => refuseSignIn(error, reply),
    }, async ({ body }, reply) => {
      const wallet = lending.signIns.walletOf(body["pass"]);
      if (!wallet) return reply.code(401).send(SIGN_IN_FIRST);
      const { ofMachine } = await versions();
      try {
        return { machines: lending.mine(wallet, checkers()).map((machine) => ({ ...machine, ...ofMachine(machine.key) })) };
      } catch (e) {
        log(`lending: a wallet's machines can't be read (${wordsOf(e)})`);
        return reply.code(500).send(CANT_LIST);
      }
    });
  };
}

const closedRoutes: Feature = async (app) => {
  for (const path of LENDING_PATHS) app.post(path, { schema: { hide: true }, onRequest: async (_request, reply) => reply.code(404).send(NO_LENDING) }, async () => NO_LENDING);
};

export function lendingRoutes(parts: LendingParts): Feature {
  const { allowed, lending, versions, checkers, log } = parts;
  return async (app) => {
    app.register(joiningRoute(parts));
    app.register(lending ? machineRoutes({ allowed, lending, versions, checkers, log }) : closedRoutes);
    if (lending) app.register(signInRoutes({ allowed, lending, log }));
  };
}
