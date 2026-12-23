import { useCallback, useEffect, useRef, useState } from "react";
import { useServices } from "../page/services.ts";
import { loadProfile } from "./loadProfile.ts";
import type { ProfileAnswer } from "./loadProfile.ts";
import type { Profile } from "./profile.ts";

type Loaded = {
  readonly wallet: string;
  readonly answer: ProfileAnswer;
};

export type ShownProfile = {
  readonly answer: ProfileAnswer | null;
  readonly refresh: () => void;
  readonly retry: () => void;
  readonly keep: (profile: Profile) => void;
};

function afterAnswer(shown: Loaded | null, next: Loaded): Loaded {
  const isStillShown = shown?.wallet === next.wallet && shown.answer.kind === "found";
  return isStillShown && next.answer.kind !== "found" ? shown : next;
}

export function useProfile(wallet: string | null): ShownProfile {
  const { server } = useServices();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const asking = useRef<string | null>(null);
  const refresh = useCallback(() => {
    if (!wallet || asking.current === wallet) return;
    asking.current = wallet;
    void loadProfile(server, wallet).then((answer) => {
      if (asking.current !== wallet) return;
      asking.current = null;
      setLoaded((shown) => afterAnswer(shown, { wallet, answer }));
    });
  }, [server, wallet]);
  useEffect(() => {
    refresh();
    return () => setLoaded(null);
  }, [refresh]);
  return {
    answer: loaded && loaded.wallet === wallet ? loaded.answer : null,
    refresh,
    retry: () => {
      setLoaded(null);
      refresh();
    },
    keep: (profile) => setLoaded({ wallet: profile.wallet, answer: { kind: "found", profile } }),
  };
}
