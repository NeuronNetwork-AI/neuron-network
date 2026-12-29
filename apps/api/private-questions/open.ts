import { AppendLog } from "../append-log/index.ts";
import { evidenceOf } from "./marks.ts";
import { PrivateRoom } from "./private-room.ts";

const MOST_BYTES = 256 * 1024 * 1024;
const SWEEP_EVERY_MS = 1000;

export type PrivateSettings = { readonly machines: readonly string[]; readonly marksFile: string };

export function openPrivateQuestions({ machines, marksFile, site }: PrivateSettings & { readonly site: string }): PrivateRoom {
  const marks = new AppendLog(marksFile);
  const room = new PrivateRoom({ listed: machines, site, mostBytes: MOST_BYTES, onWrong: (mark) => void marks.add(evidenceOf(mark)) });
  setInterval(() => room.sweep(), SWEEP_EVERY_MS).unref();
  return room;
}
