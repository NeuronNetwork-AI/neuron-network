import allowance from "../../../../../packages/sdk/idl/neuron_allowance.json";
import bridge from "../../../../../packages/sdk/idl/neuron_bridge.json";
import check from "../../../../../packages/sdk/idl/neuron_check.json";
import receipts from "../../../../../packages/sdk/idl/neuron_receipts.json";
import record from "../../../../../packages/sdk/idl/neuron_record.json";
import settlement from "../../../../../packages/sdk/idl/neuron_settlement.json";
import type { Idl } from "./idl.ts";
import { parseIdl } from "./parseIdl.ts";

export type ProgramFacts = {
  readonly title: string;
  readonly devnet: boolean;
  readonly behind: string | null;
  readonly blurb: string;
};

export type Program = ProgramFacts & {
  readonly idl: Idl;
};

export function describeProgram(idl: unknown, facts: ProgramFacts): Program {
  return { ...facts, idl: parseIdl(idl, facts.title) };
}

export const PROGRAMS: readonly Program[] = [
  describeProgram(allowance, {
    title: "neuron_allowance",
    devnet: true,
    behind: null,
    blurb:
      "A USDC vault per assistant, spendable by its session key only within owner-set rules. Payments outside the rules become spend requests the owner approves or cancels. Events are emitted as CPI events (read them with `cpiEventsOf`).",
  }),
  describeProgram(bridge, {
    title: "neuron_bridge",
    devnet: false,
    behind: null,
    blurb:
      "Moves SPL tokens between Solana and Neuron Network (our rollup); one program on both chains. On Solana: per-asset vaults, numbered deposits folded into a hash chain, and `finalize_withdrawal`, which pays a Neuron Network withdrawal once a Merkle proof shows it in a state root `neuron_settlement` has settled. On Neuron Network (`rollup_*`): the relayer mints wrapped tokens in deposit order; `rollup_withdraw` burns them and writes a permanent withdrawal record.",
  }),
  describeProgram(check, {
    title: "neuron_check",
    devnet: true,
    behind: null,
    blurb:
      "Rules an ordinary wallet saves about its own transactions (limits for SOL and for each token, and its contacts). A wallet app puts `begin` first and `end` last in a transaction, and `end` refuses the whole transaction if a rule is broken. The money stays in the wallet. Events are ordinary log events.",
  }),
  describeProgram(receipts, {
    title: "neuron_receipts",
    devnet: false,
    behind: null,
    blurb:
      "One constant-size log per assistant. The runtime posts Merkle roots of receipt batches; each batch extends a hash chain, and the last 8 roots stay on chain for direct verification.",
  }),
  describeProgram(record, {
    title: "neuron_record",
    devnet: true,
    behind: null,
    blurb:
      "Keeps the live story on Solana a page at a time. About once an hour the story's driver posts the record's new entries as a page: which entries, their turns, the record's fingerprint, and the lines themselves as text, sent as transaction data in pieces of 900 bytes and hashed as they arrive. A page must follow the last one exactly, and every closed page is folded into a hash chain that stays in the record's account. A page is the recorder's account of the story: it shows the text was on Solana by then and hasn't changed since.",
  }),
  describeProgram(settlement, {
    title: "neuron_settlement",
    devnet: true,
    behind:
      "The program on devnet is an older build. It doesn't have `rewind_to` or errors 6010 and 6011 yet.",
    blurb:
      "Records Neuron Network's checkpoints on Solana: forward-only, parent-linked and hash-chained. Recent state roots are verifiable on chain after a challenge window.",
  }),
];
