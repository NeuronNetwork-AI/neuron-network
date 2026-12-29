import { Till } from "../../../packages/private-question/tokens/index.ts";
import { Gateway } from "../../../packages/private-question/ways/index.ts";
import { AppendLog } from "../append-log/index.ts";
import type { Limits } from "./limits.ts";
import { privateLimits } from "./limits.ts";
import { evidenceOf } from "./marks.ts";
import { PrivateRoom } from "./private-room.ts";

const MOST_BYTES = 256 * 1024 * 1024;
const SWEEP_EVERY_MS = 1000;

export type PrivateSettings = { readonly machines: readonly string[]; readonly marksFile: string };

export type PrivateDesk = { readonly room: PrivateRoom; readonly till: Till; readonly gateway: Gateway; readonly limits: Limits };

export async function openPrivateQuestions({ machines, marksFile, site }: PrivateSettings & { readonly site: string }): Promise<PrivateDesk> {
  const marks = new AppendLog(marksFile);
  const room = new PrivateRoom({ listed: machines, site, mostBytes: MOST_BYTES, onWrong: (mark) => void marks.add(evidenceOf(mark)) });
  const [till, gateway] = await Promise.all([Till.open(Date.now()), Gateway.open(Date.now())]);
  setInterval(() => {
    room.sweep();
    void till.changeKeyIfDue(Date.now());
    void gateway.changeKeyIfDue(Date.now());
  }, SWEEP_EVERY_MS).unref();
  return { room, till, gateway, limits: privateLimits() };
}
