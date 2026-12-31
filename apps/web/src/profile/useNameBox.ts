import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { tidyName } from "./nameText.ts";

export type NameBox = {
  readonly ref: RefObject<HTMLInputElement | null>;
  readonly tidy: () => string | null;
};

export function useNameBox(name: string | null): NameBox {
  const ref = useRef<HTMLInputElement>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (name === shown.current) return;
    shown.current = name;
    if (name !== null && ref.current) ref.current.value = name;
  }, [name]);
  const tidy = () => {
    const box = ref.current;
    if (!box) return null;
    box.value = tidyName(box.value);
    return box.value;
  };
  return { ref, tidy };
}
