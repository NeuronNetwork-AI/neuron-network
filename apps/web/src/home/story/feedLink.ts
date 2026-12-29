import type { FeedSource, OpenFeed } from "../environment.ts";

export type FeedListener = {
  readonly message: (data: string) => boolean;
  readonly opened: () => void;
  readonly lost: () => void;
  readonly silent: () => void;
};

const GIVE_UP_MS = 10_000;
const RETRY_MS = 3_000;
const SLOWEST_RETRY_MS = 30_000;

type Link = {
  readonly address: string;
  readonly open: OpenFeed;
  readonly listener: FeedListener;
};

function feedUrl(address: string, lastId: string): string {
  const query = lastId ? `?last=${encodeURIComponent(lastId)}` : "";
  return `${address}/feed${query}`;
}

function refuse(listener: FeedListener, source: FeedSource | null): void {
  source?.close();
  listener.silent();
}

function waitForAnAnswer(listener: FeedListener, source: () => FeedSource | null) {
  return setTimeout(() => {
    const open = source();
    if (open) refuse(listener, open);
  }, GIVE_UP_MS);
}

function retrying(connect: () => void) {
  let tries = 0;
  let again: ReturnType<typeof setTimeout> | undefined;
  return {
    later: () => {
      again = setTimeout(connect, Math.min(SLOWEST_RETRY_MS, RETRY_MS * 2 ** tries++));
    },
    startOver: () => (tries = 0),
    stop: () => clearTimeout(again),
  };
}

export function followFeed({ address, open, listener }: Link): () => void {
  let source: FeedSource | null = null;
  let lastId = "";
  let hasConnected = false;
  const giveUp = waitForAnAnswer(listener, () => source);
  const retry = retrying(() => connect());
  const connect = () =>
    (source = open(feedUrl(address, lastId), { message, error, open: listener.opened }));
  const message = (data: string, id: string) => {
    if (id) lastId = id;
    if (!listener.message(data)) return;
    retry.startOver();
    hasConnected = true;
    clearTimeout(giveUp);
  };
  const error = () => {
    if (!hasConnected) {
      clearTimeout(giveUp);
      return refuse(listener, source);
    }
    listener.lost();
    if (source?.isClosed()) retry.later();
  };
  connect();
  return () => {
    clearTimeout(giveUp);
    retry.stop();
    source?.close();
  };
}
