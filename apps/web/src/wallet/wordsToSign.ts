import { isText } from "../server/parseFields.ts";
import { isRecord } from "../server/records.ts";
import type { JsonRecord } from "../server/records.ts";

const SIGN_IN_TEXTS = [
  "domain",
  "address",
  "statement",
  "uri",
  "version",
  "nonce",
  "issuedAt",
  "expirationTime",
] as const;

export type SignInFields = Readonly<Record<(typeof SIGN_IN_TEXTS)[number], string>> & {
  readonly resources: readonly string[];
};

export type WordsToSign = {
  readonly text: string;
  readonly signIn: SignInFields;
};

function isSignIn(fields: JsonRecord): fields is JsonRecord & SignInFields {
  const { resources } = fields;
  const hasTexts = SIGN_IN_TEXTS.every((name) => isText(fields[name]));
  return hasTexts && Array.isArray(resources) && resources.every(isText);
}

export function parseWords(answer: unknown): WordsToSign | null {
  const { sign: text, signIn } = isRecord(answer) ? answer : {};
  if (!isText(text) || !isRecord(signIn) || !isSignIn(signIn)) return null;
  return { text, signIn };
}
