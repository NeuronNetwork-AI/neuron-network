import { useCallback, useState } from "react";
import { useServices } from "../page/services.ts";
import { useRefreshWhileVisible } from "../page/useRefreshWhileVisible.ts";
import { loadModelList } from "./modelList.ts";
import type { ModelListAnswer } from "./modelList.ts";

const REFRESH_EVERY_MS = 30_000;

export type ModelListState = ModelListAnswer | { readonly kind: "loading" };

function afterAnswer(shown: ModelListState, answer: ModelListAnswer): ModelListState {
  return shown.kind === "listed" && answer.kind !== "listed" ? shown : answer;
}

export function useModelList(): ModelListState {
  const { server } = useServices();
  const [list, setList] = useState<ModelListState>({ kind: "loading" });
  const refresh = useCallback(() => {
    void loadModelList(server).then((answer) => setList((shown) => afterAnswer(shown, answer)));
  }, [server]);
  useRefreshWhileVisible(refresh, REFRESH_EVERY_MS);
  return list;
}
