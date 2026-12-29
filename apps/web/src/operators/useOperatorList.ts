import { useCallback, useRef, useState } from "react";
import { useServices } from "../page/services.ts";
import { useRefreshWhileVisible } from "../page/useRefreshWhileVisible.ts";
import type { ChainModel } from "./chainModels.ts";
import { afterAnswer, loadListing } from "./listState.ts";
import type { ListState } from "./listState.ts";

const REFRESH_EVERY_MS = 60_000;

export function useOperatorList() {
  const { server } = useServices();
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const names = useRef<readonly ChainModel[]>([]);
  const refresh = useCallback(() => {
    void loadListing(server, names.current).then((answer) => {
      if (answer.kind === "listed") names.current = answer.models;
      setList((shown) => afterAnswer(shown, answer));
    });
  }, [server]);
  useRefreshWhileVisible(refresh, REFRESH_EVERY_MS);
  const retry = () => {
    setList({ kind: "retrying" });
    refresh();
  };
  return { list, retry };
}
