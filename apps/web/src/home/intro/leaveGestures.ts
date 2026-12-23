const ENTER_KEYS = ["Enter", "Escape", "ArrowDown", "PageDown", " "];

function watchKeys(button: Element | null, leave: () => void, signal: AbortSignal): void {
  document.addEventListener(
    "keydown",
    (event) => {
      if (!ENTER_KEYS.includes(event.key) || event.target === button) return;
      event.preventDefault();
      leave();
    },
    { signal },
  );
}

function watchScrolls(leave: () => void, signal: AbortSignal): void {
  const passive = { passive: true, signal };
  let startedAt: number | null = null;
  window.addEventListener(
    "wheel",
    (event) => {
      if (event.deltaY > 6) leave();
    },
    passive,
  );
  window.addEventListener(
    "touchstart",
    (event) => (startedAt = event.touches[0]?.clientY ?? null),
    passive,
  );
  window.addEventListener(
    "touchmove",
    (event) => {
      const y = event.touches[0]?.clientY;
      if (startedAt !== null && y !== undefined && startedAt - y > 40) leave();
    },
    passive,
  );
}

export function watchForLeaving(button: Element | null, leave: () => void): () => void {
  const stop = new AbortController();
  watchKeys(button, leave, stop.signal);
  watchScrolls(leave, stop.signal);
  return () => stop.abort();
}
