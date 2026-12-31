import { useEffect, useState } from "react";

export function useHasScrolled(): boolean {
  const [hasScrolled, setHasScrolled] = useState(false);
  useEffect(() => {
    const stop = new AbortController();
    const look = () => {
      if (window.scrollY === 0) return;
      setHasScrolled(true);
      stop.abort();
    };
    window.addEventListener("scroll", look, { passive: true, signal: stop.signal });
    look();
    return () => stop.abort();
  }, []);
  return hasScrolled;
}
