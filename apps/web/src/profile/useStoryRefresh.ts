import { useEffect } from "react";

const REFRESH_EVERY_MS = 10_000;

export function useStoryRefresh(isMoving: boolean, refresh: () => void): void {
  useEffect(() => {
    if (!isMoving) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, REFRESH_EVERY_MS);
    return () => clearInterval(timer);
  }, [isMoving, refresh]);
}
