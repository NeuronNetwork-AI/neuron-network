import { fundAuthority, readRules } from "../models/index.ts";
import type { LaneSettings } from "../settings/index.ts";
import type { Llm, Log, Node } from "./ports.ts";

const SET_ALREADY = "does nothing: this chain's lane has its rules already";

function sayMachines({ keys, inviteKey, writeHere }: NonNullable<LaneSettings["outside"]>, log: Log): void {
  const changedBy = inviteKey ? `, and ${inviteKey} changes the list` : "";
  log(`model lane: operators' machines write answers under ${keys.join(", ") || "no key yet"}${changedBy}; this node ${writeHere ? "writes beside them" : "writes none itself"}`);
}

export async function checkLane(node: Node, llm: Llm, { asked, log }: { asked: LaneSettings; log: Log }): Promise<void> {
  const rules = await readRules(node.connection);
  if (!rules) return;
  const key = rules.authority?.toBase58() ?? null;
  log(`model lane: since block ${node.laneFrom}; a block's answers hold up to ${rules.maxPositions} words; ${key ? `${key} can add models` : "no key can add models"}`);
  if (asked.authority && asked.authority !== key) log(`LANE_AUTHORITY (${asked.authority}) ${SET_ALREADY}`);
  if (asked.maxPositions && asked.maxPositions !== rules.maxPositions) log(`LANE_MAX_POSITIONS (${asked.maxPositions}) ${SET_ALREADY}`);
  if (asked.outside) sayMachines(asked.outside, log);
  await fundAuthority(llm, rules.authority).catch((error: Error) => log(`couldn't put SOL on the key that adds models: ${error.message}`));
}
