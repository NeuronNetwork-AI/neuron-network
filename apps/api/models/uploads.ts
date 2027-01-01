import type { IncomingMessage, OutgoingHttpHeaders } from "node:http";

const UPLOAD = /^\/sync\/upload\/[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const PLACE = /^\d{1,15}$/;
const PIECE_MAX_BYTES = 8 * 1024 * 1024;
const PIECE_HEADERS = ["x-neuron-sha256", "x-neuron-signature", "x-neuron-sender"];

const REFUSALS = {
  query: { status: 400, error: "query", message: "Say where the piece goes: ?at=<offset>." },
  size: { status: 413, error: "size", message: `A piece is 1 to ${PIECE_MAX_BYTES} bytes, and says how long it is.` },
} as const;

type AskedOfNode = { path: string; headers: OutgoingHttpHeaders; refused?: undefined };
type Refused = { refused: (typeof REFUSALS)[keyof typeof REFUSALS] };

export const isUpload = (url: string): boolean => UPLOAD.test(url.split("?")[0] ?? "");

export function askedOfNode({ method = "", url = "", headers }: IncomingMessage): AskedOfNode | Refused {
  const [address = "", query = ""] = url.split("?");
  if (method === "GET") return { path: address, headers: {} };
  const place = new URLSearchParams(query).get("at") ?? "";
  const bytes = Number(headers["content-length"] ?? NaN);
  if (!PLACE.test(place)) return { refused: REFUSALS.query };
  if (!(bytes >= 1 && bytes <= PIECE_MAX_BYTES)) return { refused: REFUSALS.size };
  const sent = PIECE_HEADERS.flatMap((name) => (headers[name] ? [[name, headers[name]]] : []));
  return { path: `${address}?at=${place}`, headers: { "Content-Length": bytes, ...Object.fromEntries(sent) } };
}
