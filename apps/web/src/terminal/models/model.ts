import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { countOr, textOr } from "../conversation/reply.ts";

export type Model = {
  readonly id: string;
  readonly name: string;
  readonly line: string;
  readonly isHeld: boolean;
  readonly minUsd: number | null;
  readonly minFrom: string | null;
};

function parseModel(value: unknown): Model | null {
  if (!isRecord(value)) return null;
  const { id, name, minUsd, minFrom } = value;
  if (!isText(id) || !isText(name)) return null;
  return {
    id,
    name,
    line: textOr(value["line"], ""),
    isHeld: Boolean(value["holders"]),
    minUsd: isCount(minUsd) ? minUsd : null,
    minFrom: textOr(minFrom, null),
  };
}

export function parseModels(list: unknown): Model[] {
  if (!Array.isArray(list)) return [];
  const models: unknown[] = list;
  return models.map(parseModel).filter((model) => model !== null);
}

export type Status = {
  readonly textMax: number | null;
  readonly models: readonly Model[];
};

export function parseStatus(body: unknown): Status {
  const fields = isRecord(body) ? body : {};
  return { textMax: countOr(fields["textMax"], null), models: parseModels(fields["models"]) };
}
