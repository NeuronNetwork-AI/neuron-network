import type { Environment } from "../environment.ts";

export function trackScrollProgress(environment: Environment): () => void {
  const stop = new AbortController();
  const html = document.documentElement;
  let frame = 0;
  const draw = () => {
    frame = 0;
    const most = html.scrollHeight - window.innerHeight;
    html.style.setProperty("--scroll", most > 0 ? (window.scrollY / most).toFixed(4) : "0");
  };
  const onScroll = () => {
    frame ||= environment.requestFrame(draw);
  };
  window.addEventListener("scroll", onScroll, { passive: true, signal: stop.signal });
  draw();
  return () => {
    stop.abort();
    environment.cancelFrame(frame);
  };
}
