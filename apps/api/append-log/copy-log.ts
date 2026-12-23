import fs from "node:fs";
import os from "node:os";
import path from "node:path";

type Copy = { base: string; route: string; header: string; out: string; wait?: number };
type Copied = { before: number; have: number; shorter?: string; none?: true };

export function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : (process.argv[i + 1] ?? fallback);
}

export const outFile = (fallback: string): string => path.resolve(arg("out", path.join(os.homedir(), fallback)).replace(/^~(?=\/)/, os.homedir()));
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function copyLog({ base, route, header, out, wait = 10_000 }: Copy): Promise<Copied> {
  fs.mkdirSync(path.dirname(out), { recursive: true, mode: 0o700 });
  let have = fs.existsSync(out) ? fs.statSync(out).size : 0;
  const before = have;
  for (let busy = 0; ; ) {
    const r = await fetch(`${base}${route}?from=${have}`, { signal: AbortSignal.timeout(30_000) });
    if (r.status === 429 && busy < 6) {
      busy += 1;
      await sleep(wait);
      continue;
    }
    if (r.status === 416) return { before, have, shorter: ((await r.json()) as { message: string }).message };
    if (r.status === 404 && have === 0) return { before, have, none: true };
    if (!r.ok) throw new Error(`${base}${route} answered ${r.status}`);
    const next = Number(r.headers.get(`x-${header}-next`));
    const size = Number(r.headers.get(`x-${header}-size`));
    const body = Buffer.from(await r.arrayBuffer());
    if (!Number.isInteger(next) || next !== have + body.length) throw new Error("the server's answer doesn't add up; nothing was written");
    if (body.length) fs.appendFileSync(out, body, { mode: 0o600 });
    have = next;
    if (have >= size || !body.length) return { before, have };
  }
}
