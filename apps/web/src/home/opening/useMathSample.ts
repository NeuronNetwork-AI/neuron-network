import { useEffect, useState } from "react";
import { siteFile } from "../environment.ts";
import type { LoadFile } from "../environment.ts";
import { parseMathSample } from "./mathSample.ts";
import type { MathSample } from "./mathSample.ts";

async function readMathSample(load: LoadFile): Promise<MathSample | null> {
  const response = await load(siteFile("brand/zoom-data.json"));
  return parseMathSample(await response.json());
}

export function useMathSample(load: LoadFile): MathSample | null {
  const [math, setMath] = useState<MathSample | null>(null);
  useEffect(() => {
    let isLeft = false;
    readMathSample(load).then(
      (read) => {
        if (!isLeft) setMath(read);
      },
      () => undefined,
    );
    return () => {
      isLeft = true;
    };
  }, [load]);
  return math;
}
