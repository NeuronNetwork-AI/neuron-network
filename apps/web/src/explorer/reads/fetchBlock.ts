import { fullBlock } from "../live/turnBlocks.ts";
import { num } from "../format/numbers.ts";
import { networkName } from "../network/endpoint.ts";
import type { Reading } from "../reading.ts";
import { methodMissing, Missing, RpcError } from "../rpc/errors.ts";
import { parseBlock } from "../rpc/parseBlock.ts";
import type { Block } from "../rpc/parseBlock.ts";
import { readable } from "../rpc/unreadable.ts";

const OFFERED_AFTER_OLDEST = 120;

function tooOld(slot: number, network: string, message: string): Missing {
  const first = Number(/first available block:\s*(\d+)/i.exec(message)?.[1]);
  const kept = first
    ? ` ${network} keeps only its recent blocks, from about ${num(first)} on.`
    : "";
  const offered = first ? first + OFFERED_AFTER_OLDEST : null;
  return new Missing(`Block ${num(slot)} is too old to show here.${kept}`, offered);
}

function blockFailure(error: unknown, slot: number, network: string): unknown {
  if (methodMissing(error)) return new Error("This network doesn't support getBlock.");
  if (!(error instanceof RpcError)) return error;
  if (error.code === -32001) return tooOld(slot, network, error.message);
  const reasons = new Map([
    [-32004, `Block ${num(slot)} isn't available. It may not have been made yet.`],
    [-32007, `There's no block ${num(slot)}. That slot was skipped.`],
    [-32009, `Block ${num(slot)} is too old for this network's server to show.`],
  ]);
  const reason = reasons.get(error.code);
  return reason === undefined ? error : new Missing(reason);
}

export async function fetchBlock(
  reading: Reading,
  typed: string,
): Promise<{ slot: number; block: Block }> {
  const slot = Number(typed);
  if (!Number.isSafeInteger(slot) || slot < 0) {
    throw new Error("That isn't a valid block number.");
  }
  const network = networkName(reading.endpoint, reading.liveEndpoint);
  const [method, params] = fullBlock(slot);
  let result: unknown;
  try {
    result = await reading.rpc.call(method, params);
  } catch (error) {
    throw blockFailure(error, slot, network);
  }
  if (!result) throw new Missing(`There's no block ${num(slot)} on ${network}.`);
  return { slot, block: readable(parseBlock(result), "block") };
}
