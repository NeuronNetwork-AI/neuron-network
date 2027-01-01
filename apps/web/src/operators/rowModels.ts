import type { ChainModel } from "./chainModels.ts";
import type { Checker } from "./checker.ts";
import type { Row } from "./listRows.ts";
import { listed, shortKey } from "./wording.ts";
import type { Writer } from "./writer.ts";

function namesOf(addresses: readonly string[], models: readonly ChainModel[]): string | null {
  const nameOf = (address: string) =>
    models.find((model) => model.address === address)?.name ?? shortKey(address);
  return addresses.length === 0 ? null : listed(addresses.map(nameOf));
}

export function writtenModels({ models: held }: Writer, models: readonly ChainModel[]) {
  return namesOf(held, models);
}

export function checkedModels({ answers }: Checker, models: readonly ChainModel[]) {
  if (!answers || answers.mode === "none") return null;
  const checked = models.filter(({ address }) => !answers.recorded.includes(address));
  return namesOf(
    checked.map(({ address }) => address),
    models,
  );
}

function bothModels(writer: Writer, checker: Checker, models: readonly ChainModel[]) {
  const [written, checked] = [writtenModels(writer, models), checkedModels(checker, models)];
  if (written === checked) return written;
  const parts = [written && `writes with ${written}`, checked && `checks ${checked}`];
  return parts.filter((part) => part !== null).join("; ");
}

export function modelsOfRow(row: Row, models: readonly ChainModel[]): string | null {
  if (row.kind === "pending") return null;
  if (row.kind === "writer") return writtenModels(row.writer, models);
  if (row.kind === "checker") return checkedModels(row.checker, models);
  return bothModels(row.writer, row.checker, models);
}
