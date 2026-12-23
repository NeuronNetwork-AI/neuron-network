import { useEffect, useState } from "react";
import { siteFile } from "../environment.ts";
import type { LoadFile } from "../environment.ts";
import { parseZoomData } from "./zoomData.ts";
import type { ZoomData } from "./zoomData.ts";

export type ZoomDataState =
  | { readonly kind: "loading" }
  | { readonly kind: "failed" }
  | { readonly kind: "ready"; readonly data: ZoomData };

async function readZoomData(load: LoadFile): Promise<ZoomDataState> {
  const response = await load(siteFile("brand/zoom-data.json"));
  const body: unknown = await response.json();
  const data = parseZoomData(body);
  return data ? { kind: "ready", data } : { kind: "failed" };
}

export function useZoomData(load: LoadFile): ZoomDataState {
  const [state, setState] = useState<ZoomDataState>({ kind: "loading" });
  useEffect(() => {
    let isLeft = false;
    const keep = (next: ZoomDataState) => {
      if (!isLeft) setState(next);
    };
    readZoomData(load).then(keep, () => keep({ kind: "failed" }));
    return () => {
      isLeft = true;
    };
  }, [load]);
  return state;
}
