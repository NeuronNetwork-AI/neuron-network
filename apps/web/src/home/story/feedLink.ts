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

function attempts(connect: () => void, giveUp: () => void) {
  let tries = 0;
  let hasHeard = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const after = (ms: number, run: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  };
  return {
    hasHeard: () => hasHeard,
    waitForAnAnswer: () => !hasHeard && after(GIVE_UP_MS, giveUp),
    again: () => after(Math.min(SLOWEST_RETRY_MS, RETRY_MS * 2 ** tries++), connect),
    heard: () => {
      if (!hasHeard) clearTimeout(timer);
      hasHeard = true;
      tries = 0;
    },
    stop: () => clearTimeout(timer),
  };
}

export function followFeed({ address, open, listener }: Link): () => void {
  let source: FeedSource | null = null;
  let lastId = "";
  const giveUpForNow = () => {
    source?.close();
    listener.silent();
    attempt.again();
  };
  const connect = () => {
    source = open(feedUrl(address, lastId), { message, error, open: listener.opened });
    if (source) attempt.waitForAnAnswer();
  };
  const attempt = attempts(connect, giveUpForNow);
  const message = (data: string, id: string) => {
    if (id) lastId = id;
    if (listener.message(data)) attempt.heard();
  };
  const error = () => {
    if (!attempt.hasHeard()) return giveUpForNow();
    listener.lost();
    if (source?.isClosed()) attempt.again();
  };
  connect();
  return () => {
    attempt.stop();
    source?.close();
  };
}
