import { isCount, isText, parseEach } from "../server/parseFields.ts";
import { isRecord } from "../server/records.ts";
import type { JsonRecord } from "../server/records.ts";
import { isCountOrNothing, isFlag } from "./fields.ts";
import { parseFake, parseLoss } from "./parseFakes.ts";
import { parseCloser, parseDelegate, parseHandover } from "./parsePermissions.ts";
import type { History, Report, TokenNames, WalletReport } from "./report.ts";

function parseHistory(value: unknown): History | null {
  if (!isRecord(value)) return null;
  const { read, all, from, to } = value;
  if (read === 0) return { kind: "none" };
  if (!isCount(read) || !isFlag(all) || !isCountOrNothing(from) || !isCountOrNothing(to)) {
    return null;
  }
  return { kind: "read", read, all, from: from ?? null, to: to ?? null };
}

function nameOf(token: unknown): string | null {
  if (!isRecord(token)) return null;
  const name = [token["symbol"], token["name"]].find((text) => isText(text) && text !== "");
  return isText(name) ? name : null;
}

function parseTokens(value: unknown): TokenNames {
  const entries = isRecord(value) ? Object.entries(value) : [];
  return new Map(
    entries.flatMap(([mint, token]) => {
      const name = nameOf(token);
      return name === null ? [] : [[mint, name] as const];
    }),
  );
}

function parseLists(body: JsonRecord) {
  const losses = parseEach(body["losses"], parseLoss);
  const delegates = parseEach(body["delegates"], parseDelegate);
  const closers = parseEach(body["closers"], parseCloser);
  const fakes = parseEach(body["fakes"], parseFake);
  const handed = parseEach(body["handovers"], parseHandover);
  if (!losses || !delegates || !closers || !fakes || !handed) return null;
  const handovers = handed.filter(({ type }) => type === "owner");
  return { losses, delegates, closers, fakes, handovers };
}

function parseWallet(body: JsonRecord): WalletReport | null {
  const { kind, address, owner, fakeCount, strangers } = body;
  const history = parseHistory(body["history"]);
  const lists = parseLists(body);
  if (!isText(address) || !isCount(fakeCount) || !isCount(strangers)) return null;
  if (!history || !lists || (kind === "handed" && !isText(owner))) return null;
  const handedTo = kind === "handed" && isText(owner) ? owner : null;
  const tokens = parseTokens(body["tokens"]);
  return { kind: "wallet", address, handedTo, history, fakeCount, strangers, tokens, ...lists };
}

export function parseReport(body: unknown): Report | null {
  if (!isRecord(body) || !isText(body["kind"])) return null;
  const { kind, wallet } = body;
  if (kind === "wallet" || kind === "empty" || kind === "handed") return parseWallet(body);
  if (kind === "token-account") return isText(wallet) ? { kind, wallet } : null;
  const what = kind === "mint" || kind === "program" ? kind : "other";
  return { kind: "not-a-wallet", what };
}
