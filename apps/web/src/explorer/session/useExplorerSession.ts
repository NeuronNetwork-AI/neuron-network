import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RefObject } from "react";
import { deviceStorage } from "../../page/deviceStorage.ts";
import { useServices } from "../../page/services.ts";
import { BLANK } from "./board.ts";
import { createSession } from "./session.ts";
import { watchedFetch } from "./watchedFetch.ts";
import { browserSha256 } from "./world.ts";

function browserWorld(view: RefObject<HTMLDivElement | null>) {
  return {
    place: location,
    stores: {
      local: deviceStorage(() => localStorage),
      session: deviceStorage(() => sessionStorage),
    },
    sha256: globalThis.crypto?.subtle ? browserSha256 : undefined,
    view: () => view.current,
  };
}

export function useExplorerSession() {
  const { restarts } = useServices();
  const [{ board, actions, start }] = useState(createSession);
  const view = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fetch = watchedFetch(restarts, () => location.href);
    return start({ ...browserWorld(view), fetch });
  }, [start, restarts]);
  const snapshot = useSyncExternalStore(board.subscribe, board.state, () => BLANK);
  return { snapshot, actions, view };
}
