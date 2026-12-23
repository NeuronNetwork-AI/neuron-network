export type LoadFile = (url: URL, init?: RequestInit) => Promise<Response>;

export type FeedHandlers = {
  readonly message: (data: string, lastId: string) => void;
  readonly open: () => void;
  readonly error: () => void;
};

export type FeedSource = {
  readonly isClosed: () => boolean;
  readonly close: () => void;
};

export type OpenFeed = (url: string, handlers: FeedHandlers) => FeedSource;

export type Environment = {
  readonly now: () => number;
  readonly requestFrame: (draw: (now: number) => void) => number;
  readonly cancelFrame: (frame: number) => void;
  readonly random: () => number;
  readonly load: LoadFile;
  readonly openFeed: OpenFeed | null;
};

function openEventSource(url: string, handlers: FeedHandlers): FeedSource {
  const source = new EventSource(url);
  source.onmessage = (event: MessageEvent<string>) =>
    handlers.message(event.data, event.lastEventId);
  source.onopen = () => handlers.open();
  source.onerror = () => handlers.error();
  return {
    isClosed: () => source.readyState === EventSource.CLOSED,
    close: () => source.close(),
  };
}

export function browserEnvironment(): Environment {
  return {
    now: () => performance.now(),
    requestFrame: (draw) => requestAnimationFrame(draw),
    cancelFrame: (frame) => cancelAnimationFrame(frame),
    random: () => Math.random(),
    load: (url, init) => fetch(url, init),
    openFeed: typeof EventSource === "undefined" ? null : openEventSource,
  };
}

export function siteFile(path: string): URL {
  return new URL(path, document.baseURI);
}
