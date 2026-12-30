import { versionIn } from "./version.ts";

const WITHIN_MS = 2_000;
const ASKED_AGAIN_MS = 30_000;

type Said = { version: string | null; at: number };

async function askNode(nodeUrl: string): Promise<string | null> {
  try {
    const answer = await fetch(`${nodeUrl}/sync`, { signal: AbortSignal.timeout(WITHIN_MS) });
    const said: unknown = await answer.json();
    return typeof said === "object" && said !== null && "software" in said ? versionIn(said.software) : null;
  } catch {
    return null;
  }
}

export function networkVersion(nodeUrl: () => string, now: () => number = Date.now): () => Promise<string | null> {
  let asked: Promise<Said> | null = null;
  const ask = async (): Promise<Said> => ({ version: await askNode(nodeUrl()), at: now() });
  return async () => {
    const said = await (asked ??= ask());
    const isWorthAsking = said.version === null && now() - said.at >= ASKED_AGAIN_MS;
    if (isWorthAsking) asked = null;
    return said.version;
  };
}
