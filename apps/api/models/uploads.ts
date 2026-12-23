import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";
import { pass, refuse } from "../http/index.ts";

const UPLOAD = /^\/sync\/upload\/[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const PLACE = /^\d{1,15}$/;
const PIECE_MAX_BYTES = 8 * 1024 * 1024;
const SIGNED_HEADERS = ["x-neuron-sha256", "x-neuron-signature"];

export const isUpload = (address: string): boolean => UPLOAD.test(address);

export function passUpload(req: IncomingMessage, res: ServerResponse, nodeUrl: string): void {
  const [address = "", query = ""] = (req.url ?? "").split("?");
  if (req.method !== "POST") return pass(req, res, new URL(address, nodeUrl), {});
  const place = new URLSearchParams(query).get("at") ?? "";
  const bytes = Number(req.headers["content-length"] ?? NaN);
  if (!PLACE.test(place)) return refuse(req, res, 400, "query", "Say where the piece goes: ?at=<offset>.");
  if (!(bytes >= 1 && bytes <= PIECE_MAX_BYTES)) return refuse(req, res, 413, "size", `A piece is 1 to ${PIECE_MAX_BYTES} bytes, and says how long it is.`);
  const headers: OutgoingHttpHeaders = { "Content-Length": bytes };
  for (const name of SIGNED_HEADERS) if (req.headers[name]) headers[name] = req.headers[name];
  return pass(req, res, new URL(`${address}?at=${place}`, nodeUrl), headers);
}
