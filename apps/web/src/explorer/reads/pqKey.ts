import { decodeBase58, encodeBase58 } from "../../bytes/base58.ts";
import { toHex } from "../bytes/encodings.ts";
import { pqScheme } from "../decode/pqInstruction.ts";
import { DEVNET } from "../network/endpoint.ts";
import { PQ_PROGRAM } from "../programs/labels.ts";
import { isLive } from "../reading.ts";
import type { Reading } from "../reading.ts";
import { parseAccount } from "../rpc/parseAccount.ts";
import { valueOf } from "../rpc/shapes.ts";
import type { PostQuantumKey } from "../words/absentSentence.ts";

export type Sha256 = (bytes: Uint8Array<ArrayBuffer>) => Promise<Uint8Array>;

const RECORD_LENGTH = 74;

function hasKeys(reading: Reading): boolean {
  if (reading.endpoint === DEVNET) return false;
  return !isLive(reading) || reading.chain?.keysFrom !== undefined;
}

async function recordAddress(address: string, sha256: Sha256): Promise<string | null> {
  const [owner, program] = [decodeBase58(address), decodeBase58(PQ_PROGRAM)];
  if (!owner || !program) return null;
  const seeded = new Uint8Array([...owner, ...new TextEncoder().encode("pq"), ...program]);
  return encodeBase58(await sha256(seeded));
}

function keyIn(record: string, address: string, head: Uint8Array): PostQuantumKey | null {
  if (head.length < RECORD_LENGTH || head[0] !== 1) return null;
  if (encodeBase58(head.subarray(8, 40)) !== address) return null;
  const required = ((head[2] ?? 0) & 1) === 1;
  const fingerprint = toHex(head.subarray(40, 72));
  return { record, scheme: pqScheme(head[1] ?? 0), required, fingerprint };
}

async function fetchKey(reading: Reading, address: string, record: string) {
  const slice = { offset: 0, length: RECORD_LENGTH };
  const options = { encoding: "base64", commitment: "confirmed", dataSlice: slice };
  const result = await reading.rpc.call("getAccountInfo", [record, options]);
  const account = parseAccount(valueOf(result));
  if (!account || account.owner !== PQ_PROGRAM) return null;
  return keyIn(record, address, account.data);
}

export async function postQuantumKey(
  reading: Reading,
  address: string,
  sha256: Sha256 | undefined,
): Promise<PostQuantumKey | null> {
  if (!hasKeys(reading) || !sha256) return null;
  try {
    const record = await recordAddress(address, sha256);
    return record === null ? null : await fetchKey(reading, address, record);
  } catch {
    return null;
  }
}
