import { OperatorError, Operators } from "./operators.ts";
import type { Block, LoggedReport, OperatorsInfo, OperatorsList, PendingChecker, SignedReport } from "./operators.ts";

const NODE_WAIT_MS = 5_000;

export type LogInfo = { bytes: number; head: string | null };
export type ReportsLog = { readonly bytes: number; add: (entry: LoggedReport) => boolean; info: () => LogInfo };
export type ReportsSources = {
  log: ReportsLog;
  logged: (add: (entry: Record<string, unknown> | null) => void) => void;
  file: string;
  maxBytes: number;
  oddAfter: number;
  chain: string;
  nodeUrl: () => string;
};
export type TakenReport = { ok: true; id: string; agrees: boolean | null } & OperatorsInfo;
export type OpenReports = {
  file: string;
  take: (body: SignedReport, client: string) => Promise<TakenReport>;
  list: () => OperatorsList;
  pending: () => PendingChecker[];
  info: () => OperatorsInfo & { record: LogInfo };
  reset: (chain: string) => void;
};

type NodeBlock = { blockhash: string; neuron?: { stateRoot: string } } | null | undefined;

async function askNode<Result>(url: string, method: string, params: unknown[]): Promise<Result> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(NODE_WAIT_MS) });
  return ((await r.json()) as { result: Result }).result;
}

async function ourBlock(url: string, slot: number): Promise<Block | null> {
  const block = await askNode<NodeBlock>(url, "getBlock", [slot, { transactionDetails: "none", rewards: false }]);
  return block?.neuron ? { blockhash: block.blockhash, stateRoot: block.neuron.stateRoot } : null;
}

export function openReports({ log, logged, file, maxBytes, oddAfter, chain, nodeUrl }: ReportsSources): OpenReports {
  const operators = new Operators({
    chain,
    tip: async () => askNode<number>(nodeUrl(), "getSlot", []),
    block: async (slot) => ourBlock(nodeUrl(), slot),
    limits: { oddAfter },
  });
  logged((entry) => operators.addLogged(entry));
  return {
    file,
    take: async (body, client) => {
      if (log.bytes >= maxBytes) throw new OperatorError("log", "This server's log of reports is full. Reports aren't taken for now.", { status: 503 });
      let entry;
      try {
        entry = await operators.take(body, client);
      } catch (e) {
        if (e instanceof OperatorError) throw e;
        throw new OperatorError("down", "The chain isn't answering right now. The next report will do.", { status: 503 });
      }
      if (!log.add(entry)) throw new OperatorError("down", "The report couldn't be saved just now. The next one will do.", { status: 503 });
      operators.taken(entry);
      return { ok: true, id: entry.id, agrees: entry.agrees, ...operators.info() };
    },
    list: () => operators.list(),
    pending: () => operators.pending(),
    info: () => ({ ...operators.info(), record: log.info() }),
    reset: (nextChain) => operators.reset(nextChain),
  };
}
