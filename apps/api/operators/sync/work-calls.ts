import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";
import { pass, refuse } from "../../http/index.ts";
import { versionIn } from "../versions/version.ts";

const KB = 1024;
const CALL_MAX = {
  take: 64 * KB,
  words: 4096 * KB,
  answers: 4096 * KB,
  checked: 4096 * KB,
  cards: 64 * KB,
  invite: 64 * KB,
  join: KB,
  requests: KB,
  link: 2 * KB,
  unblock: 64 * KB,
};
type Call = keyof typeof CALL_MAX;
export const CALLS = Object.keys(CALL_MAX) as Call[];

export const WORK = new RegExp(`^/sync/work/(${CALLS.join("|")})$`);

export function passWork(req: IncomingMessage, res: ServerResponse, nodeUrl: string, answered?: (status: number) => void): void {
  const url = (req.url ?? "").split("?")[0] ?? "";
  const call = WORK.exec(url)?.[1] as Call | undefined;
  if (!call || req.method !== "POST") return refuse(req, res, 404, "none", "There is no such call.");
  const max = CALL_MAX[call];
  const length = Number(req.headers["content-length"] ?? NaN);
  if (!(length >= 1 && length <= max)) return refuse(req, res, 413, "size", `A call is 1 to ${max} bytes, and says how long it is.`);
  const headers: OutgoingHttpHeaders = { "Content-Length": length };
  for (const name of ["x-neuron-key", "x-neuron-signature"]) if (req.headers[name]) headers[name] = req.headers[name];
  const software = req.headers["user-agent"];
  if (software !== undefined && versionIn(software)) headers["user-agent"] = software;
  return pass(req, res, new URL(url, nodeUrl), headers, answered);
}
