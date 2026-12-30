import { isRecord } from "../server/records.ts";
import type { ConnectedWallet } from "../wallet/wallet.ts";
import { numberOr, readable, textOr } from "./fields.ts";
import { versionOf } from "./version.ts";
import { dropMachinesPass, readMachinesPass } from "./machinesPass.ts";
import type { PassKeeper } from "./machinesPass.ts";

const TIMEOUT_MS = 10_000;
const NOT_SIGNED_IN = 401;
const SIGN_IN_FIRST =
  "Sign in with your wallet to see its machines. Signing is free and moves no funds.";

export type Machine = {
  readonly key: string;
  readonly status: string;
  readonly written: number;
  readonly wrong: number;
  readonly software: string | null;
  readonly old: boolean;
};

export type Look =
  | { readonly kind: "no-wallet" }
  | { readonly kind: "listed"; readonly wallet: string; readonly machines: readonly Machine[] }
  | { readonly kind: "signed-out"; readonly wallet: string; readonly note: string }
  | { readonly kind: "closed" | "failed"; readonly wallet: string };

export type MachinesView = {
  readonly shownFor: string | null;
  readonly note: string | null;
  readonly machines: readonly Machine[];
  readonly asksToSignIn: boolean;
};

export const NOTHING_LOOKED_AT: MachinesView = {
  shownFor: null,
  note: null,
  machines: [],
  asksToSignIn: false,
};

export const signedOut = (wallet: string, note = SIGN_IN_FIRST): Look => ({
  kind: "signed-out",
  wallet,
  note,
});

function parseMachine(machine: unknown): Machine | null {
  if (!isRecord(machine)) return null;
  const { key, status, written, wrong } = machine;
  if (typeof key !== "string") return null;
  return {
    key,
    status: textOr(status, ""),
    written: numberOr(written, 0),
    wrong: numberOr(wrong, 0),
    software: versionOf(machine["software"]),
    old: machine["old"] === true,
  };
}

export function parseMachines(answer: unknown): readonly Machine[] | null {
  if (!isRecord(answer) || !Array.isArray(answer["machines"])) return null;
  return readable(answer["machines"], parseMachine);
}

export async function lookAtMachines(
  keeper: PassKeeper,
  { address: wallet }: ConnectedWallet,
): Promise<Look> {
  const pass = readMachinesPass(keeper, wallet);
  if (!pass) return signedOut(wallet);
  try {
    const call = { path: "/feed/operators/mine", timeoutMs: TIMEOUT_MS };
    const response = await keeper.server.send(call, { pass });
    if (response.status === NOT_SIGNED_IN) {
      dropMachinesPass(keeper);
      return signedOut(wallet);
    }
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
  if (look.kind === "signed-out") {
    return { ...NOTHING_LOOKED_AT, note: look.note, asksToSignIn: true };
  }
  if (look.kind === "listed") {
    const note = look.machines.length === 0 ? "No machine is linked to this wallet yet." : null;
    return { shownFor: look.wallet, note, machines: look.machines, asksToSignIn: false };
  }
  if (view.shownFor === look.wallet) return view;
  return { ...NOTHING_LOOKED_AT, note: noteOnFailure(look.kind) };
}
