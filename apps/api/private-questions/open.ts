import { Till } from "../../../packages/private-question/tokens/index.ts";
import { Gateway } from "../../../packages/private-question/ways/index.ts";
import { AppendLog } from "../append-log/index.ts";
import type { Limits } from "./limits.ts";
import { privateLimits } from "./limits.ts";
import { readFolder } from "./folder.ts";
import { evidenceOf, failureOf } from "./marks.ts";
import { PrivateRoom } from "./private-room.ts";
import { trialsFrom } from "./trials.ts";

const MOST_BYTES = 256 * 1024 * 1024;
const SWEEP_EVERY_MS = 1000;

export type PrivateSettings = { readonly folder: string };

export type PrivateDesk = { readonly room: PrivateRoom; readonly till: Till; readonly gateway: Gateway; readonly limits: Limits };

export async function openPrivateQuestions({ folder, site }: PrivateSettings & { readonly site: string }): Promise<PrivateDesk> {
  const { machines, known, marksFile } = readFolder(folder);
  const marks = new AppendLog(marksFile);
  const room = new PrivateRoom({
    listed: machines.map(({ id }) => id),
    site,
    mostBytes: MOST_BYTES,
    startTrial: trialsFrom({ machines, known }),
    onWrong: (mark) => void marks.add(evidenceOf(mark)),
    onFailed: (proof) => void marks.add(failureOf(proof)),
  });
  const [till, gateway] = await Promise.all([Till.open(Date.now()), Gateway.open(Date.now())]);
  setInterval(() => {
    room.sweep();
    void till.changeKeyIfDue(Date.now());
    void gateway.changeKeyIfDue(Date.now());
  }, SWEEP_EVERY_MS).unref();
  return { room, till, gateway, limits: privateLimits() };
}
