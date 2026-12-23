import { useEffect, useState } from "react";
import { useServices } from "../page/services.ts";
import { useWallet } from "../wallet/useWallet.ts";
import type { ConnectedWallet } from "../wallet/wallet.ts";
import type { WalletSession } from "../wallet/WalletSession.ts";
import { profileLink } from "./profileLink.ts";
import type { ProfileLink } from "./profileLink.ts";
import { useBrowserValue } from "./useBrowserValue.ts";

const RESUME_PATIENCE_MS = 10_000;

export type Reader = {
  readonly link: ProfileLink;
  readonly me: ConnectedWallet | null;
  readonly isResumeOver: boolean;
  readonly expectedAddress: string | null;
};

function resumeOrGiveUp(session: WalletSession): Promise<unknown> {
  const patience = new Promise((resolve) => setTimeout(resolve, RESUME_PATIENCE_MS));
  return Promise.race([session.resume(), patience]);
}

function useResumeIsOver(link: ProfileLink): boolean {
  const { wallet } = useServices();
  const [isOver, setOver] = useState(false);
  const isWanted = link.kind === "own" || link.kind === "theirs";
  useEffect(() => {
    if (isWanted) void resumeOrGiveUp(wallet).then(() => setOver(true));
  }, [wallet, isWanted]);
  return isOver;
}

export function useReader(): Reader {
  const search = useBrowserValue<string | null>(() => location.search, null);
  const link = profileLink(search);
  const state = useWallet();
  const isResumeOver = useResumeIsOver(link);
  const isHeard = link.kind !== "broken" && state.kind === "connected";
  const isExpected = state.kind === "returning" && !isResumeOver;
  return {
    link,
    me: isHeard ? state.wallet : null,
    isResumeOver,
    expectedAddress: isExpected ? state.address : null,
  };
}
