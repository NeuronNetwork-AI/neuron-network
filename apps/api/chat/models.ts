import fs from "node:fs";

export type ListedModel = { id: string; model: string; name: string; line: string; address: string | null; system?: string | null; holders?: boolean };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isMissing = (value: unknown): value is null | undefined => value === null || value === undefined;

function listedModel(file: string, entry: unknown): ListedModel {
  const { id, model, name, line, address, system, holders } = isObject(entry) ? entry : {};
  const isFilled = (value: unknown): value is string => typeof value === "string" && value !== "";
  if (!isFilled(id) || !isFilled(model) || !isFilled(name) || !isFilled(line)) throw new Error(`${file}: every model needs an id, a model, a name and a line`);
  if (holders !== undefined && typeof holders !== "boolean") throw new Error(`${file}: "holders" is true or false (${id})`);
  if (!(isMissing(address) || typeof address === "string") || !(isMissing(system) || typeof system === "string")) throw new Error(`${file}: "address" and "system" are text (${id})`);
  return { id, model, name, line, address: address ?? null, ...(system === undefined ? {} : { system }), ...(holders === undefined ? {} : { holders }) };
}

export function readerModels({ file, model, name }: { file: string | undefined; model: string; name: string }): ListedModel[] {
  if (!file) return [{ id: model, model, name, line: "", address: null }];
  const list: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(list) || !list.length) throw new Error(`${file} must list at least one model`);
  const models = list.map((entry) => listedModel(file, entry));
  if (new Set(models.map(({ id }) => id)).size !== models.length) throw new Error(`${file}: two models have the same id`);
  return models;
}

export function readerSessionsFile(file: string | null, id: string, index: number): string | null {
  if (!file || index === 0) return file;
  return file.replace(/(\.json)?$/, `-${id}$1`);
}
