import { chatRoutes } from "../chat/index.ts";
import type { ChatParts } from "../chat/index.ts";
import type { Feature } from "../contract/index.ts";
import { explorerRoutes } from "../explorer/index.ts";
import type { ExplorerParts } from "../explorer/index.ts";
import type { Allowed } from "../http/index.ts";
import { modelsRoutes } from "../models/index.ts";
import type { ModelsParts } from "../models/index.ts";
import { operatorsRoutes } from "../operators/index.ts";
import type { OperatorsParts } from "../operators/index.ts";
import { picksRoutes } from "../picks/index.ts";
import type { PicksParts } from "../picks/index.ts";
import { privateQuestionRoutes } from "../private-questions/index.ts";
import type { PrivateParts } from "../private-questions/index.ts";
import { profileRoutes } from "../profile/index.ts";
import type { ProfileParts } from "../profile/index.ts";
import { storyRoutes } from "../story/index.ts";
import type { StoryParts } from "../story/index.ts";
import { walletGateRoutes } from "../wallet-gate/index.ts";
import type { WalletGateParts } from "../wallet-gate/index.ts";

export type WebParts = { allowed: Allowed; explorer: Omit<ExplorerParts, "allowed">; models: Omit<ModelsParts, "allowed">; picks: Omit<PicksParts, "allowed">; operators: Omit<OperatorsParts, "allowed">; story: Omit<StoryParts, "allowed">; profile: Omit<ProfileParts, "allowed">; walletGate: Omit<WalletGateParts, "allowed">; chat: Omit<ChatParts, "allowed">; privateQuestions: Omit<PrivateParts, "allowed"> };

export function everyFeature({ allowed, explorer, models, picks, operators, story, profile, walletGate, chat, privateQuestions }: WebParts): Feature[] {
  return [picksRoutes({ allowed, ...picks }), explorerRoutes({ allowed, ...explorer }), modelsRoutes({ allowed, ...models }), operatorsRoutes({ allowed, ...operators }), storyRoutes({ allowed, ...story }), profileRoutes({ allowed, ...profile }), walletGateRoutes({ allowed, ...walletGate }), chatRoutes({ allowed, ...chat }), privateQuestionRoutes({ allowed, ...privateQuestions })];
}
