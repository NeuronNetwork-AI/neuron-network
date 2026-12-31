import { parseChatEvent } from "../conversation/parseEvent.ts";
import type { Desk } from "./Desk.ts";
import { hear } from "./hear.ts";

const RETRY_MS = 5_000;
const CLOSED = 2;

export function follow(desk: Desk): void {
  desk.closeStream();
  const { chat } = desk.state().conversation;
  if (!chat) return;
  const source = desk.server.listen(`/feed/chat/events?chat=${encodeURIComponent(chat)}`);
  if (!source) return;
  desk.source = source;
  source.onmessage = (message: MessageEvent) => {
    const event = parseChatEvent(message.data);
    if (event) hear(desk, event);
  };
  source.onerror = () => {
    if (source.readyState !== CLOSED || desk.source !== source) return;
    desk.timers.later(RETRY_MS, () => {
      if (desk.source === source) follow(desk);
    });
  };
}
