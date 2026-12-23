import type { IncomingMessage, ServerResponse } from "node:http";
import type { StoryEvent } from "./events.ts";

const BACKLOG_MAX = 600;
const PING_MS = 15_000;

export type SentEvent = StoryEvent & { t: number; seq?: number };
type KeptEvent = StoryEvent & { t: number; seq: number };
export type FeedPlace = { run: string; started: number; seq: number; backlog: KeptEvent[] };

export type Feed = {
  readonly clients: Set<ServerResponse>;
  readonly recorded: SentEvent[];
  readonly run: string;
  readonly started: number;
  emit: (event: StoryEvent) => void;
  emitLive: (event: StoryEvent) => void;
  follow: (req: IncomingMessage, res: ServerResponse, hello: () => object) => void;
  keepOpen: () => void;
  restore: (place: FeedPlace) => void;
  toJSON: () => FeedPlace;
};

const asMessage = (event: object): string => `data: ${JSON.stringify(event)}\n\n`;
const asNumberedMessage = (event: KeptEvent): string => `id: ${event.seq}\n${asMessage(event)}`;

function lastSeen(req: IncomingMessage): number {
  const query = new URLSearchParams((req.url || "").split("?")[1] || "");
  return Number(req.headers["last-event-id"] || query.get("last") || 0);
}

export function openFeed({ recording = false }: { recording?: boolean } = {}): Feed {
  const clients = new Set<ServerResponse>();
  const recorded: SentEvent[] = [];
  let at: FeedPlace = { run: Date.now().toString(36), started: Date.now(), seq: 0, backlog: [] };

  const toAll = (text: string): void => {
    for (const res of clients) res.write(text);
  };
  const sinceStart = (): number => Date.now() - at.started;

  return {
    clients,
    recorded,
    get run() { return at.run; },
    get started() { return at.started; },
    emit: (event) => {
      at.seq += 1;
      const kept = { ...event, t: sinceStart(), seq: at.seq };
      at.backlog.push(kept);
      if (at.backlog.length > BACKLOG_MAX) at.backlog.splice(0, at.backlog.length - BACKLOG_MAX);
      if (recording) recorded.push(kept);
      toAll(asNumberedMessage(kept));
    },
    emitLive: (event) => {
      const live = { ...event, t: sinceStart() };
      if (recording) recorded.push(live);
      toAll(asMessage(live));
    },
    follow: (req, res, hello) => {
      const teller = hello();
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.write("retry: 3000\n\n");
      const last = lastSeen(req);
      const oldest = at.backlog[0]?.seq ?? at.seq + 1;
      const resume = last > 0 && last >= oldest - 1 && last <= at.seq;
      res.write(asMessage({ ...teller, resume }));
      for (const event of at.backlog) if (!resume || event.seq > last) res.write(asNumberedMessage(event));
      clients.add(res);
      req.on("close", () => clients.delete(res));
    },
    keepOpen: () => { setInterval(() => toAll(": ping\n\n"), PING_MS).unref(); },
    restore: ({ run, started, seq, backlog }) => { at = { run, started, seq, backlog }; },
    toJSON: () => ({ ...at }),
  };
}
