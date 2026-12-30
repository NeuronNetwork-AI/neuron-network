import { useEffect, useRef } from "react";

export function useOpenFromAddress(hash: string) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const openIfAsked = () => {
      if (location.hash === hash && details.current) details.current.open = true;
    };
    openIfAsked();
    window.addEventListener("hashchange", openIfAsked);
    return () => window.removeEventListener("hashchange", openIfAsked);
  }, [hash]);
  return details;
}
