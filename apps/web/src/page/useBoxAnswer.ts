import { useEffect, useState } from "react";

const RESIZE_SETTLE_MS = 150;

export function useBoxAnswer(box: HTMLElement | null, ask: (box: HTMLElement) => boolean): boolean {
  const [answer, setAnswer] = useState(false);
  useEffect(() => {
    if (!box) return undefined;
    const measure = () => setAnswer(ask(box));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const measureOnceResized = () => {
      clearTimeout(timer);
      timer = setTimeout(measure, RESIZE_SETTLE_MS);
    };
    measure();
    window.addEventListener("load", measure);
    window.addEventListener("resize", measureOnceResized);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("load", measure);
      window.removeEventListener("resize", measureOnceResized);
    };
  }, [box, ask]);
  return answer;
}
