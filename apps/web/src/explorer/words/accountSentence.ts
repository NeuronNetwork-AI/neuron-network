import type { LaneAccount } from "../decode/laneAccount.ts";
import type { NeuronAccount } from "../decode/neuronAccount.ts";
import type { TokenAccount } from "../decode/tokenAccount.ts";
import { plural, sol } from "../format/numbers.ts";
import type { Directory } from "../programs/labels.ts";
import type { Conversation } from "../rpc/parseConversation.ts";
import { conversationSentence } from "./conversationSentence.ts";
import { LANE_ABOUT, laneSentence, llmProgramSentence, llmSentence } from "./modelSentences.ts";
import type { DescribedModelAccount } from "./modelSentences.ts";
import { addressPart, plain } from "./parts.ts";
import type { Sentence } from "./parts.ts";

export type AccountSubject =
  | {
      readonly kind: "conversation";
      readonly conversation: Conversation | null;
      readonly isStory: boolean;
    }
  | { readonly kind: "lane"; readonly account: Exclude<LaneAccount, { kind: "conversation" }> }
  | { readonly kind: "laneProgram" }
  | {
      readonly kind: "model";
      readonly account: DescribedModelAccount;
      readonly speaker: string | undefined;
    }
  | { readonly kind: "llmProgram"; readonly onLane: boolean }
  | { readonly kind: "program"; readonly network: string }
  | { readonly kind: "neuron"; readonly account: NeuronAccount }
  | { readonly kind: "token"; readonly account: TokenAccount }
  | { readonly kind: "wallet"; readonly lamports: number }
  | { readonly kind: "other"; readonly owner: string; readonly bytes: number };

export type AccountWords = { readonly title: string; readonly sentence: Sentence };

type Place = { readonly name: string | undefined; readonly directory: Directory };

function walletWords(lamports: number, name: string | undefined): string {
  if (name !== "The story's server") return `A wallet holding ${sol(lamports)}.`;
  return `The story's server's wallet. It signs each character's prompt and pays the fees, ${sol(lamports)} left.`;
}

function plainWords(
  subject: Extract<AccountSubject, { kind: "program" | "neuron" | "token" | "wallet" }>,
  name: string | undefined,
): string {
  switch (subject.kind) {
    case "program":
      return `A program: code that runs on ${subject.network}.`;
    case "neuron":
      return `A ${subject.account.program} account (${subject.account.name}).`;
    case "token":
      return `A ${subject.account.kind.toLowerCase()}.`;
    case "wallet":
      return walletWords(subject.lamports, name);
  }
}

function titled(title: string, words: string, { name }: Place): AccountWords {
  return { title: name || title, sentence: [plain(words)] };
}

type Listed = Extract<
  AccountSubject,
  { kind: "conversation" | "lane" | "laneProgram" | "model" | "llmProgram" }
>;

function modelTitle(subject: Extract<Listed, { kind: "lane" | "model" | "llmProgram" }>) {
  if (subject.kind === "lane") return laneSentence(subject.account);
  if (subject.kind === "llmProgram") return llmProgramSentence(subject.onLane);
  return llmSentence(subject.account, subject.speaker);
}

function modelWords(subject: Listed, place: Place): AccountWords {
  if (subject.kind === "conversation") {
    const sentence = conversationSentence(subject.conversation, subject.isStory);
    return { title: place.name || "Conversation", sentence };
  }
  if (subject.kind === "laneProgram") return titled("Model lane", LANE_ABOUT, place);
  const { title, words } = modelTitle(subject);
  return titled(title, words, place);
}

function ownedWords(owner: string, bytes: number, { name, directory }: Place): AccountWords {
  const rest = plain(`, storing ${plural(bytes, "byte")}.`);
  const sentence = [plain("An account owned by "), addressPart(owner, directory), rest];
  return { title: name || "Account", sentence };
}

export function accountWords(subject: AccountSubject, place: Place): AccountWords {
  switch (subject.kind) {
    case "conversation":
    case "lane":
    case "laneProgram":
    case "model":
    case "llmProgram":
      return modelWords(subject, place);
    case "other":
      return ownedWords(subject.owner, subject.bytes, place);
    case "program":
    case "neuron":
    case "token":
    case "wallet":
      return titled("Account", plainWords(subject, place.name), place);
  }
}
