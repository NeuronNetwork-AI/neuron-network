import { useState } from "react";
import { useServices } from "../page/services.ts";
import { removeApprovals } from "./removeApprovals.ts";
import type { Removal } from "./removeApprovals.ts";
import type { WalletReport } from "./report.ts";
import { NOTHING_TOLD } from "./told.ts";
import type { Told } from "./told.ts";

export type ApprovalsGiven = {
  readonly report: WalletReport;
  readonly removed: ReadonlySet<string>;
  readonly firstTold: Told | null;
  readonly onRemoved: (removal: Removal) => void;
};

export function useApprovalsChoice({ report, removed, firstTold, onRemoved }: ApprovalsGiven) {
  const { server, wallet } = useServices();
  const [unticked, setUnticked] = useState<ReadonlySet<number>>(new Set());
  const [isSending, setSending] = useState(false);
  const [told, tell] = useState<Told>(firstTold ?? NOTHING_TOLD);
  const { address: owner, delegates } = report;
  const isTicked = delegates.map(({ account }, at) => !removed.has(account) && !unticked.has(at));
  const ticked = new Set(delegates.filter((_, at) => isTicked[at]).map(({ account }) => account));
  const chosen = delegates.filter(({ account }) => !removed.has(account) && ticked.has(account));

  const tick = (at: number, isOn: boolean) => {
    const others = [...unticked].filter((other) => other !== at);
    setUnticked(new Set(isOn ? others : [...others, at]));
    setSending(false);
  };

  const remove = async () => {
    if (!chosen.length) return;
    setSending(true);
    const removal = await removeApprovals({ owner, chosen, server, wallet, tell });
    setSending(false);
    if (removal) onRemoved(removal);
  };

  const count = isTicked.filter(Boolean).length;
  return { isTicked, count, isSending, told, tick, remove: () => void remove() };
}
