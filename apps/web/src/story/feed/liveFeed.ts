import type { Hello } from "./events.ts";
import type { Link } from "./link.ts";
import { parseFeedMessage } from "./parseEvent.ts";
import { replayFeed } from "./replayFeed.ts";

const RETRY_MS = 3000;
const CLOSED = 2;

function liveStatus({ server }: Link) {
  const label = server.isLocal ? "Live on your computer" : "Live on Neuron Network";
  return { mode: "live", label } as const;
}

function greet(link: Link, hello: Hello): void {
  if (hello.isResume && hello.run === link.run) return link.room.refresh(hello);
  if (link.run !== null) link.room.empty();
  link.run = hello.run;
  link.room.hear(hello);
}

function received(link: Link, message: MessageEvent, stopGivingUp: () => void): void {
  if (Number(message.lastEventId)) link.lastId = Number(message.lastEventId);
  const event = parseFeedMessage(message.data);
  if (!event) return;
  if (!link.isOpened) {
    link.isOpened = true;
    stopGivingUp();
    link.room.empty();
  }
  if (event.type !== "pause") {
    link.room.isUpdating = false;
    link.room.showStatus(liveStatus(link));
  }
  if (event.type === "hello") return greet(link, event);
  link.room.hear(event);
}

function dropped(link: Link, source: EventSource, stopGivingUp: () => void): void {
  if (!link.isOpened) {
    stopGivingUp();
    source.close();
    return void replayFeed(link, connect);
  }
  const label = link.room.isUpdating ? "Updating" : "Reconnecting";
  link.room.showStatus({ mode: null, label });
  if (source.readyState === CLOSED) link.timers.later(RETRY_MS, () => connect(link));
}

export function connect(link: Link): void {
  const path = link.lastId ? `/feed?last=${link.lastId}` : "/feed";
  const source = link.server.listen(path);
  if (!source) return void replayFeed(link, connect);
  link.source = source;
  const patienceMs = link.server.isLocal ? 1500 : 8000;
  const stopGivingUp = link.timers.later(patienceMs, () => {
    if (link.isOpened) return;
    source.close();
    void replayFeed(link, connect);
  });
  source.onmessage = (message: MessageEvent) => received(link, message, stopGivingUp);
  source.onerror = () => dropped(link, source, stopGivingUp);
}
