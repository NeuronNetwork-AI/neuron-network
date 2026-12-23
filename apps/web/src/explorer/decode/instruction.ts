import { decodeBase58 } from "../../bytes/base58.ts";
import { shortened } from "../format/numbers.ts";
import {
  ASSOCIATED_TOKEN_PROGRAM,
  COMPUTE_BUDGET_PROGRAM,
  LANE,
  PQ_PROGRAM,
  SYSTEM_PROGRAM,
  TOKEN_2022_PROGRAM,
  TOKEN_PROGRAM,
} from "../programs/labels.ts";
import type { Directory } from "../programs/labels.ts";
import type { Programs } from "../programs/loadPrograms.ts";
import type { RawInstruction } from "../rpc/parseMessage.ts";
import { decodeIdlInstruction } from "./idlInstruction.ts";
import { undecoded } from "./instructionShape.ts";
import type { Decoded, Instruction } from "./instructionShape.ts";
import * as native from "./nativeInstruction.ts";
import { decodePostQuantum } from "./pqInstruction.ts";
import { decodeLaneInstruction, decodeLlmInstruction } from "./taggedInstruction.ts";

export type Known = { readonly directory: Directory; readonly programs: Programs };

type Decode = (data: Uint8Array, keys: readonly string[]) => Decoded;

const BUILT_IN: ReadonlyMap<string, Decode> = new Map([
  [SYSTEM_PROGRAM, native.decodeSystem],
  [TOKEN_PROGRAM, native.decodeToken],
  [TOKEN_2022_PROGRAM, native.decodeToken],
  [ASSOCIATED_TOKEN_PROGRAM, native.decodeAssociatedToken],
  [COMPUTE_BUDGET_PROGRAM, native.decodeComputeBudget],
  [PQ_PROGRAM, decodePostQuantum],
]);

function decoderOf(programId: string, { directory, programs }: Known): Decode {
  if (directory.isLlm(programId)) return decodeLlmInstruction;
  if (programId === LANE) return decodeLaneInstruction;
  const program = programs.get(programId);
  if (program) return (data, keys) => decodeIdlInstruction(program, data, keys);
  return BUILT_IN.get(programId) ?? ((_data, keys) => undecoded(keys));
}

export function decodeInstruction(
  raw: RawInstruction,
  keys: readonly string[],
  known: Known,
): Instruction {
  const programId = keys[raw.programIdIndex] ?? "";
  const accounts = raw.accounts.map((index) => keys[index] ?? "");
  const data = decodeBase58(raw.data) ?? new Uint8Array();
  const label = known.directory.label(programId) ?? shortened(programId);
  return { ...decoderOf(programId, known)(data, accounts), programId, label };
}

export function modelInstruction(
  instructions: readonly Instruction[],
  directory: Directory,
): Instruction | undefined {
  const lane = instructions.filter((each) => each.lane && each.name !== "unknown");
  const add = lane.find((each) => each.name === "Add");
  const main =
    lane.find((each) => each.name === "Ask") ?? lane.find((each) => each.name !== "Add") ?? lane[0];
  if (!main) return instructions.find((each) => directory.isLlm(each.programId));
  const opened = lane.some((each) => each.name === "Open");
  return { ...main, prompt: add?.prompt ?? main.prompt, opened };
}
