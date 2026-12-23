import { isHome } from "../conversation/conversation.ts";
import { newsAfter } from "../view/storyNews.ts";
import type { Desk } from "./Desk.ts";
import { isPhone } from "./media.ts";

const INFO_TIMEOUT_MS = 8_000;

export async function loadNow(desk: Desk): Promise<void> {
  if (!isHome(desk.state().conversation) || document.hidden || isPhone()) return;
  try {
    const response = await desk.server.read({ path: "/rpc/info", timeoutMs: INFO_TIMEOUT_MS });
    if (!response.ok) return;
    const info: unknown = await response.json();
    desk.change({ story: newsAfter(desk.state().story, info) });
  } catch {
    return;
  }
}
