import fs from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

type CopyRequest = { base: string; route: string; header: string; out: string; waitMs?: number; timeoutMs?: number };
type CopySize = { before: number; have: number };
type Copied = CopySize & ({ shorter?: never; none?: never } | { shorter: string; none?: never } | { shorter?: never; none: true });

const MAX_WAITS = 6;
const TOO_MANY_REQUESTS = 429;
const PAST_THE_END = 416;
const NOT_FOUND = 404;

const sizeOf = (file: string): number => (fs.existsSync(file) ? fs.statSync(file).size : 0);

async function partOf(answer: Response, header: string, from: number): Promise<{ body: Buffer; next: number; size: number }> {
  const next = Number(answer.headers.get(`x-${header}-next`));
  const size = Number(answer.headers.get(`x-${header}-size`));
  const body = Buffer.from(await answer.arrayBuffer());
  if (next !== from + body.length) throw new Error("the server's answer doesn't add up; nothing was written");
  return { body, next, size };
}

export async function copyLog({ base, route, header, out, waitMs = 10_000, timeoutMs = 30_000 }: CopyRequest): Promise<Copied> {
  fs.mkdirSync(path.dirname(out), { recursive: true, mode: 0o700 });
  const before = sizeOf(out);
  let have = before;
  let waits = 0;
  while (true) {
    const answer = await fetch(`${base}${route}?from=${have}`, { signal: AbortSignal.timeout(timeoutMs) });
    if (answer.status === TOO_MANY_REQUESTS && waits < MAX_WAITS) {
      waits += 1;
      await sleep(waitMs);
      continue;
    }
    if (answer.status === PAST_THE_END) return { before, have, shorter: ((await answer.json()) as { message: string }).message };
    if (answer.status === NOT_FOUND && have === 0) return { before, have, none: true };
    if (!answer.ok) throw new Error(`${base}${route} answered ${answer.status}`);
    const { body, next, size } = await partOf(answer, header, have);
    if (body.length) fs.appendFileSync(out, body, { mode: 0o600 });
    have = next;
    if (have >= size || !body.length) return { before, have };
  }
}
