import { typed } from "../contract/index.ts";
import type { Feature } from "../contract/index.ts";
import { clientOf } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import { machineModels } from "./cards/machine-models.ts";
import { cardsRoute } from "./cards/routes.ts";
import { checkerKeys, keysOf, linkedBeforeToday } from "./lending/checker-links.ts";
import type { LastAsked } from "./lending/last-asked.ts";
import { joining } from "./lending/machines.ts";
import type { JoiningMachine } from "./lending/machines.ts";
import { wordsOf } from "./lending/node-files.ts";
import { lendingRoutes } from "./lending/routes.ts";
import type { LendingLists, OpenLending } from "./lending/routes.ts";
import { writers } from "./lending/writers.ts";
import { withReconnecting } from "./reconnecting.ts";
import type { OpenReports } from "./reports/open-reports.ts";
import { NO_REPORTS, reportsRoutes } from "./reports/routes.ts";
import { ListAnswers } from "./schemas.ts";
import { downloadRoutes, workRoutes } from "./sync/routes.ts";
import { READ_CALLS, TOO_MANY } from "./too-many.ts";
import { versionsOf } from "./versions/machine-versions.ts";
import type { Versions } from "./versions/machine-versions.ts";

const LIST_MAX = 500;

export type OperatorsParts = {
  allowed: Allowed;
  nodeUrl: () => string;
  lane: boolean;
  lists: LendingLists | null;
  startedAt: number;
  lastAsked: Pick<LastAsked, "note" | "last"> | null;
  reports: Pick<OpenReports, "file" | "take" | "list" | "pending" | "info"> | null;
  lending: OpenLending | null;
  log?: (line: string) => void;
};

type ListParts = Omit<OperatorsParts, "nodeUrl" | "lane" | "lending" | "log"> & { log: (line: string) => void; versions: () => Promise<Versions>; models: () => (key: string) => string[] };

function listRoute({ allowed, lists, startedAt, lastAsked, reports, versions, models, log }: ListParts): Feature {
  const machinesJoining = (checkers: ReadonlySet<string>): JoiningMachine[] => {
    if (!lists) return [];
    try {
      return joining({ ...lists, log, checkers });
    } catch (e) {
      log(`operators: the machines joining can't be read (${wordsOf(e)})`);
      return [];
    }
  };

  return async (app) => {
    typed(app).get("/feed/operators/list", { schema: { summary: "Every machine that checks the chain, writes answers or is joining", response: ListAnswers } }, async ({ raw }, reply) => {
      if (!reports) return reply.code(404).send(NO_REPORTS);
      if (!allowed(clientOf(raw), READ_CALLS)) return reply.code(429).send(TOO_MANY);
      const { ofMachine, ofReport } = await versions();
      const modelsOf = models();
      const now = Date.now();
      const list = reports.list();
      const checking = reports.pending();
      const linkedOf = linkedBeforeToday({ dataDir: lists && lists.dataDir, now, log });
      const { operators, active, reports: count } = reports.info();
      const lastAskedBy = (key: string): number | null => (lastAsked ? lastAsked.last(key) : null);
      return {
        count: operators,
        active,
        reports: count,
        at: new Date(now).toISOString(),
        list: list.slice(0, LIST_MAX).map((checker) => ({ ...checker, old: ofReport(checker.software).old, linked: linkedOf(checker.key) })),
        writers: lists ? withReconnecting(writers({ ...lists, log }), { startedAt, now, lastAsked: lastAskedBy }).map((writer) => ({ ...writer, ...ofMachine(writer.key), models: modelsOf(writer.key) })) : null,
        pending: [...machinesJoining(keysOf(list, checking)), ...checking.slice(0, LIST_MAX)],
      };
    });
  };
}

export function operatorsRoutes({ log = console.error, ...parts }: OperatorsParts): Feature {
  const { allowed, nodeUrl, lane, lists, lastAsked, reports, lending } = parts;
  const versions = versionsOf({ nodeUrl, dataDir: lists && lists.dataDir, log });
  const models = machineModels({ dataDir: lists && lists.dataDir, log });
  return async (app) => {
    app.register(reportsRoutes({ allowed, reports, log }));
    app.register(listRoute({ ...parts, versions, models, log }));
    app.register(cardsRoute({ allowed, lists }));
    app.register(lendingRoutes({ allowed, lists, lending, versions, checkers: checkerKeys(reports), log }));
    app.register(downloadRoutes({ allowed, nodeUrl, isOpen: reports !== null }));
    app.register(workRoutes({ allowed, nodeUrl, lane, lastAsked }));
  };
}
