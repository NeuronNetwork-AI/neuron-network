import { PublicKey } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import { PROGRAM_ID } from "../../../packages/lane-client/lane.cjs";

const RULES_ADDRESS = PublicKey.findProgramAddressSync([Buffer.from("rules")], PROGRAM_ID)[0];
const MARK = "NLRU";
const EXPIRY_AT = 8;
const POSITIONS_AT = 16;
const AUTHORITY_AT = 32;
const AUTHORITY_END = 64;

export type LaneRules = { expirySlots: number; maxPositions: number; authority: PublicKey | null };

export async function readRules(connection: Connection): Promise<LaneRules | null> {
  const account = await connection.getAccountInfo(RULES_ADDRESS, "processed");
  if (!account?.owner.equals(PROGRAM_ID)) return null;
  const { data } = account;
  if (data.length < AUTHORITY_AT || data.subarray(0, MARK.length).toString() !== MARK) return null;
  const authority = data.subarray(AUTHORITY_AT, AUTHORITY_END);
  const isNamed = data.length >= AUTHORITY_END && authority.some((byte) => byte !== 0);
  return {
    expirySlots: Number(data.readBigUInt64LE(EXPIRY_AT)),
    maxPositions: Number(data.readBigUInt64LE(POSITIONS_AT)),
    authority: isNamed ? new PublicKey(authority) : null,
  };
}
