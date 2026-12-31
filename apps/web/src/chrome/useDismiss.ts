import { useEffect, useRef } from "react";

export function useDismiss<Opener extends HTMLElement>(isOpen: boolean, close: () => void) {
  const area = useRef<HTMLDivElement>(null);
  const opener = useRef<Opener>(null);
  useEffect(() => {
    if (!isOpen) return undefined;
    const closeFromOutside = ({ target }: Event) => {
      if (target instanceof Node && !area.current?.contains(target)) close();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close();
      opener.current?.focus();
    };
    document.addEventListener("click", closeFromOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("click", closeFromOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isOpen, close]);
  return { area, opener };
}
