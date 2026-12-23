import { isText } from "../server/parseFields.ts";
import { isRecord } from "../server/records.ts";

export type Character = {
  readonly name: string;
  readonly about: string;
  readonly trait: string;
  readonly type: string;
  readonly love: string;
};

export function parseCharacter(value: unknown): Character | null {
  if (!isRecord(value)) return null;
  const { name, about, trait, type, love } = value;
  if (!isText(name) || !isText(about) || !isText(trait)) return null;
  return isText(type) && isText(love) ? { name, about, trait, type, love } : null;
}
