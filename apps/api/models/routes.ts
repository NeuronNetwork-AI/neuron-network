import type { IncomingMessage, ServerResponse } from "node:http";
import { clientOf, sendJson } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import type { ModelList } from "./model-list.ts";
import { isUpload, passUpload } from "./uploads.ts";

const LIST_CALLS = 2;
const UPLOAD_CALLS = 5;
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" };
const NOT_OPEN = { error: "closed", message: "The terminal isn't open right now." };
const NO_LANE = { error: "lane", message: "This chain doesn't have the model lane." };
const NODE_SILENT = { error: "node", message: "The node didn't answer; try again in a moment." };

export type ModelsParts = { allowed: Allowed; nodeUrl: () => string; lane: boolean; list: (() => Promise<ModelList>) | null };

export function modelsRoutes({ allowed, nodeUrl, lane, list }: ModelsParts) {
  const offered = (req: IncomingMessage, res: ServerResponse) => {
    if (!list) return sendJson(res, 404, NOT_OPEN);
    if (!allowed(clientOf(req), LIST_CALLS)) return sendJson(res, 429, TOO_MANY);
    return list().then((models) => sendJson(res, 200, models), () => sendJson(res, 502, NODE_SILENT));
  };

  const upload = (req: IncomingMessage, res: ServerResponse) => {
    if (!lane) return sendJson(res, 404, NO_LANE);
    if (!allowed(clientOf(req), UPLOAD_CALLS)) return sendJson(res, 429, TOO_MANY);
    return passUpload(req, res, nodeUrl());
  };

  const isList = (method: string, address: string) => method === "GET" && address === "/feed/models";

  return {
    takes: (method: string, address: string) => isList(method, address) || ((method === "GET" || method === "POST") && isUpload(address)),
    answer: (req: IncomingMessage, res: ServerResponse, address: string) => (isList(req.method ?? "", address) ? offered(req, res) : upload(req, res)),
  };
}
