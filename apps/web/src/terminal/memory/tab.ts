import type { DeviceStorage } from "../../page/deviceStorage.ts";
import type { Conversation } from "../conversation/conversation.ts";
import { CHAT_KEY, CHAT_MODEL_KEY } from "./keys.ts";

export function keptChat(tab: DeviceStorage, before: Conversation, after: Conversation): void {
  if (before.chat === after.chat && before.chatModel === after.chatModel) return;
  if (after.chat === null) {
    tab.remove(CHAT_KEY);
    tab.remove(CHAT_MODEL_KEY);
    return;
  }
  tab.write(CHAT_KEY, after.chat);
  tab.write(CHAT_MODEL_KEY, after.chatModel ?? "");
}
