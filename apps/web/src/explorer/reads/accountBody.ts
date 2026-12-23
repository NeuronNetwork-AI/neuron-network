import type { Field } from "../decode/value.ts";
import { mintDecimalsOf } from "../decode/tokenAccount.ts";
import { addressIn } from "../decode/value.ts";
import type { Reading } from "../reading.ts";
import { parseAccount } from "../rpc/parseAccount.ts";
import { valueOf } from "../rpc/shapes.ts";
import { sessionContents, conversationContents } from "../story/contents.ts";
import type { Contents } from "../story/contents.ts";
import { storyText } from "../story/storyText.ts";
import type { AccountSubject } from "../words/accountSentence.ts";
import { conversationFields } from "../words/conversationSentence.ts";

export type AccountBody = {
  readonly contents: Contents | null;
  readonly details: readonly Field[];
  readonly decimals: number | undefined;
};

const EMPTY: AccountBody = { contents: null, details: [], decimals: undefined };

async function mintDecimals(reading: Reading, mint: string): Promise<number | undefined> {
  try {
    const result = await reading.rpc.call("getAccountInfo", [mint, { encoding: "base64" }]);
    const account = parseAccount(valueOf(result));
    return account ? mintDecimalsOf(account.data) : undefined;
  } catch {
    return undefined;
  }
}

async function sessionStory(
  reading: Reading,
  address: string,
  model: string,
  isCharacter: boolean,
): Promise<Contents | null> {
  try {
    const source = { rpc: reading.rpc, vocabs: reading.caches.vocabs };
    return sessionContents(await storyText(source, address, model), isCharacter);
  } catch {
    return null;
  }
}

async function modelBody(
  reading: Reading,
  address: string,
  subject: Extract<AccountSubject, { kind: "model" }>,
): Promise<AccountBody> {
  const { account } = subject;
  if (account.kind !== "session") return { ...EMPTY, details: account.fields };
  const model = addressIn(account.fields, "model") ?? "";
  const isCharacter = subject.speaker !== undefined;
  const contents = await sessionStory(reading, address, model, isCharacter);
  return { ...EMPTY, contents, details: account.fields };
}

function conversationBody(subject: Extract<AccountSubject, { kind: "conversation" }>): AccountBody {
  const { conversation, isStory } = subject;
  if (!conversation) return EMPTY;
  const { text } = conversation;
  const contents = text === undefined ? null : conversationContents(text, isStory);
  return { ...EMPTY, contents, details: conversationFields(conversation) };
}

async function fieldsBody(reading: Reading, fields: readonly Field[]): Promise<AccountBody> {
  const mint = addressIn(fields, "mint");
  const decimals = mint === undefined ? undefined : await mintDecimals(reading, mint);
  return { ...EMPTY, details: fields, decimals };
}

export async function accountBody(
  reading: Reading,
  address: string,
  subject: AccountSubject,
): Promise<AccountBody> {
  switch (subject.kind) {
    case "conversation":
      return conversationBody(subject);
    case "model":
      return modelBody(reading, address, subject);
    case "lane":
      return "fields" in subject.account ? { ...EMPTY, details: subject.account.fields } : EMPTY;
    case "neuron":
      return fieldsBody(reading, subject.account.fields);
    case "token":
      return subject.account.kind === "Token mint"
        ? { ...EMPTY, details: subject.account.fields, decimals: subject.account.decimals }
        : fieldsBody(reading, subject.account.fields);
    case "laneProgram":
    case "llmProgram":
    case "program":
    case "wallet":
    case "other":
      return EMPTY;
  }
}
