import { isRecord } from "../server/records.ts";
import type { Server } from "../server/Server.ts";
import { numberOr, readable, textOr } from "./fields.ts";

const TIMEOUT_MS = 10_000;

export type Machine = {
  readonly key: string;
  readonly status: string;
  readonly written: number;
  readonly wrong: number;
};

export type Look =
  | { readonly kind: "no-wallet" }
  | { readonly kind: "listed"; readonly wallet: string; readonly machines: readonly Machine[] }
  | { readonly kind: "closed" | "failed"; readonly wallet: string };

export type MachinesView = {
  readonly shownFor: string | null;
  readonly note: string | null;
  readonly machines: readonly Machine[];
};

const CONNECT =
  "Connect your wallet with the button at the top of the page to link a machine and see yours.";

export const NOTHING_LOOKED_AT: MachinesView = { shownFor: null, note: CONNECT, machines: [] };

function parseMachine(machine: unknown): Machine | null {
  if (!isRecord(machine)) return null;
  const { key, status, written, wrong } = machine;
  if (typeof key !== "string") return null;
  return {
    key,
    status: textOr(status, ""),
    written: numberOr(written, 0),
    wrong: numberOr(wrong, 0),
  };
}

export function parseMachines(answer: unknown): readonly Machine[] | null {
  if (!isRecord(answer) || !Array.isArray(answer["machines"])) return null;
  return readable(answer["machines"], parseMachine);
}

export async function lookAtMachines(server: Server, wallet: string): Promise<Look> {
  const path = `/feed/operators/mine?wallet=${encodeURIComponent(wallet)}`;
  try {
    const response = await server.read({ path, timeoutMs: TIMEOUT_MS });
    if (response.status === 404) return { kind: "closed", wallet };
    const machines = response.ok ? parseMachines(await response.json()) : null;
    return machines ? { kind: "listed", wallet, machines } : { kind: "failed", wallet };
  } catch {
    return { kind: "failed", wallet };
  }
}

function noteOnFailure(kind: "closed" | "failed"): string {
  return kind === "closed"
    ? "Lending with a wallet isn't open here yet."
    : "Your machines didn't load. This page tries again every 30 seconds.";
}

export function afterLook(view: MachinesView, look: Look): MachinesView {
  if (look.kind === "no-wallet") return NOTHING_LOOKED_AT;
  if (look.kind === "listed") {
    const note = look.machines.length === 0 ? "No machine is linked to this wallet yet." : null;
    return { shownFor: look.wallet, note, machines: look.machines };
  }
  if (view.shownFor === look.wallet) return view;
  return { shownFor: view.shownFor, note: noteOnFailure(look.kind), machines: [] };
}
