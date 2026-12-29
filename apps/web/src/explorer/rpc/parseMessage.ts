import { isText, parseEach } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { allRead, isNatural, listOrNone, parseNatural, parseText, textOr } from "./shapes.ts";

export type RawInstruction = {
  readonly programIdIndex: number;
  readonly accounts: readonly number[];
  readonly data: string;
};

export type Header = {
  readonly numRequiredSignatures: number;
  readonly numReadonlySignedAccounts: number;
  readonly numReadonlyUnsignedAccounts: number;
};

export type ConfigEntry = readonly [name: string, value: unknown];

export type Message = {
  readonly header: Header;
  readonly accountKeys: readonly string[];
  readonly instructions: readonly RawInstruction[];
  readonly recentBlockhash: string;
  readonly lookupTables: readonly string[];
  readonly config: readonly ConfigEntry[];
};

export function parseInstruction(instruction: unknown): RawInstruction | null {
  if (!isRecord(instruction)) return null;
  const { programIdIndex } = instruction;
  const accounts = listOrNone(instruction["accounts"], parseNatural);
  const data = textOr(instruction["data"], "");
  if (!isNatural(programIdIndex) || !accounts || data === null) return null;
  return { programIdIndex, accounts, data };
}

function parseHeader(header: unknown): Header | null {
  if (!isRecord(header)) return null;
  const shape = {
    numRequiredSignatures: parseNatural(header["numRequiredSignatures"]),
    numReadonlySignedAccounts: parseNatural(header["numReadonlySignedAccounts"]),
    numReadonlyUnsignedAccounts: parseNatural(header["numReadonlyUnsignedAccounts"]),
  };
  return allRead(shape) ? shape : null;
}

function parseLookup(lookup: unknown): string | null {
  return isRecord(lookup) && isText(lookup["accountKey"]) ? lookup["accountKey"] : null;
}

function configEntries(config: unknown): ConfigEntry[] | null {
  if (config === undefined || config === null) return [];
  if (!isRecord(config)) return null;
  return Object.entries(config).filter(([, value]) => value !== null && value !== undefined);
}

export function parseMessage(message: unknown): Message | null {
  if (!isRecord(message)) return null;
  const shape = {
    header: parseHeader(message["header"]),
    accountKeys: parseEach(message["accountKeys"], parseText),
    instructions: parseEach(message["instructions"], parseInstruction),
    recentBlockhash: textOr(message["recentBlockhash"], ""),
    lookupTables: listOrNone(message["addressTableLookups"], parseLookup),
    config: configEntries(message["transactionConfig"]),
  };
  return allRead(shape) ? shape : null;
}
