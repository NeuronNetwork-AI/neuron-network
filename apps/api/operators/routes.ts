import { typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import { clientOf } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import type { LastAsked } from "./lending/last-asked.ts";
import { joining } from "./lending/machines.ts";
import type { JoiningMachine } from "./lending/machines.ts";
import { wordsOf } from "./lending/node-files.ts";
import { lendingRoutes } from "./lending/routes.ts";
import type { LendingLists, OpenLending } from "./lending/routes.ts";
import { writers } from "./lending/writers.ts";
import { withReconnecting } from "./reconnecting.ts";
import type { OpenReports } from "./reports/reports-log.ts";
import { NO_REPORTS, reportsRoutes } from "./reports/routes.ts";
import { ListAnswers } from "./schemas.ts";
import { downloadRoutes, workRoutes } from "./sync/routes.ts";
import { READ_CALLS, TOO_MANY } from "./too-many.ts";

export type OperatorsParts = {
  allowed: Allowed;
  nodeUrl: () => string;
  lane: boolean;
  lists: LendingLists | null;
  startedAt: number;
  lastAsked: Pick<LastAsked, "note" | "last"> | null;
  reports: Pick<OpenReports, "file" | "take" | "list" | "pending"> | null;
  lending: OpenLending | null;
  log?: (line: string) => void;
};

type ListParts = Omit<OperatorsParts, "nodeUrl" | "lane" | "lending" | "log"> & { log: (line: string) => void };

function listRoute({ allowed, lists, startedAt, lastAsked, reports, log }: ListParts): Feature {
  const machinesJoining = (): JoiningMachine[] => {
    if (!lists) return [];
    try {
      return joining(lists.dataDir, lists.first, Date.now() / 1000, log);
    } catch (e) {
      log(`operators: the machines joining can't be read (${wordsOf(e)})`);
      return [];
    }
  };

  return async (app) => {
    typed(app).get("/feed/operators/list", { schema: { summary: "Every machine that checks the chain, writes answers or is joining", response: ListAnswers } }, async ({ raw }, reply) => {
      if (!reports) return reply.code(404).send(NO_REPORTS);
      if (!allowed(clientOf(raw), READ_CALLS)) return reply.code(429).send(TOO_MANY);
      const machines = {
        checked: reports.list(),
        writers: lists ? writers(lists.dataDir, lists.first, lists.chances, log) : null,
        pending: [...machinesJoining(), ...reports.pending()],
      };
      return withReconnecting(machines, { startedAt, now: Date.now(), lastAsked: (key) => (lastAsked ? lastAsked.last(key) : null) });
    });
  };
}

export function operatorsRoutes({ log = console.error, ...parts }: OperatorsParts): Feature {
  const { allowed, nodeUrl, lane, lists, lastAsked, reports, lending } = parts;
  return async (app) => {
    app.register(reportsRoutes({ allowed, reports, log }));
    app.register(listRoute({ ...parts, log }));
    app.register(lendingRoutes({ allowed, lists, lending, log }));
    app.register(downloadRoutes({ allowed, nodeUrl, isOpen: reports !== null }));
    app.register(workRoutes({ allowed, nodeUrl, lane, lastAsked }));
  };
}
