type Fire = (word: string | null) => void;

export type Signals = {
  readonly onFire: (handle: Fire) => () => void;
  readonly fire: (word: string | null) => void;
  readonly onIntroLeave: (handle: () => void) => () => void;
  readonly leaveIntro: () => void;
};

function channel<Sent>() {
  const handlers = new Set<(sent: Sent) => void>();
  return {
    on: (handle: (sent: Sent) => void) => {
      handlers.add(handle);
      return () => void handlers.delete(handle);
    },
    send: (sent: Sent) => handlers.forEach((handle) => handle(sent)),
  };
}

export function createSignals(): Signals {
  const fired = channel<string | null>();
  const left = channel<void>();
  return {
    onFire: fired.on,
    fire: fired.send,
    onIntroLeave: left.on,
    leaveIntro: () => left.send(),
  };
}

export function isBehindIntro(canvas: Element): boolean {
  return document.documentElement.classList.contains("intro-on") && !canvas.closest(".intro");
}
