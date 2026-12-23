import { isCount, isText, parseEach } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import type { Account, Field, Idl, Instruction, ProgramError, TypeDefinition } from "./idl.ts";
import { parseTypeName } from "./parseTypeName.ts";

function parseListIfAny<Item>(list: unknown, parse: (item: unknown) => Item | null): Item[] | null {
  return list === undefined ? [] : parseEach(list, parse);
}

function parseDocs(docs: unknown): string | null {
  const lines = parseListIfAny(docs, (line) => (isText(line) ? line : null));
  return lines && lines.join(" ");
}

function parseName(item: unknown): string | null {
  return isRecord(item) && isText(item["name"]) ? item["name"] : null;
}

function parseField(field: unknown): Field | null {
  if (!isRecord(field)) return null;
  const [name, type, docs] = [
    parseName(field),
    parseTypeName(field["type"]),
    parseDocs(field["docs"]),
  ];
  return name === null || type === null || docs === null ? null : { name, type, docs };
}

function parseAccount(account: unknown): Account | null {
  if (!isRecord(account)) return null;
  const [name, docs] = [parseName(account), parseDocs(account["docs"])];
  if (name === null || docs === null) return null;
  return {
    name,
    docs,
    writable: account["writable"] === true,
    signer: account["signer"] === true,
    optional: account["optional"] === true,
    hasFixedAddress: isText(account["address"]),
    hasPda: isRecord(account["pda"]),
  };
}

function parseInstruction(instruction: unknown): Instruction | null {
  if (!isRecord(instruction)) return null;
  const name = parseName(instruction);
  const docs = parseDocs(instruction["docs"]);
  const args = parseEach(instruction["args"], parseField);
  const accounts = parseEach(instruction["accounts"], parseAccount);
  if (name === null || docs === null || !args || !accounts) return null;
  return { name, docs, args, accounts };
}

function parseType(definition: unknown): TypeDefinition | null {
  if (!isRecord(definition) || !isRecord(definition["type"])) return null;
  const name = parseName(definition);
  const docs = parseDocs(definition["docs"]);
  const fields = parseListIfAny(definition["type"]["fields"], parseField);
  return name === null || docs === null || !fields ? null : { name, docs, fields };
}

function parseError(error: unknown): ProgramError | null {
  if (!isRecord(error)) return null;
  const { code, msg = "" } = error;
  const name = parseName(error);
  return isCount(code) && name !== null && isText(msg) ? { code, name, message: msg } : null;
}

function parseRecord(idl: unknown): Idl | null {
  if (!isRecord(idl) || !isText(idl["address"])) return null;
  const instructions = parseEach(idl["instructions"], parseInstruction);
  const accountNames = parseListIfAny(idl["accounts"], parseName);
  const eventNames = parseListIfAny(idl["events"], parseName);
  const types = parseListIfAny(idl["types"], parseType);
  const errors = parseListIfAny(idl["errors"], parseError);
  if (!instructions || !accountNames || !eventNames || !types || !errors) return null;
  return { address: idl["address"], instructions, accountNames, eventNames, types, errors };
}

export function parseIdl(idl: unknown, program: string): Idl {
  const parsed = parseRecord(idl);
  if (!parsed) throw new Error(`the IDL of ${program} is not one this page can show`);
  return parsed;
}
