import { useCallback, useState } from "react";
import type { HTMLAttributes } from "react";
import { scrollsSideways } from "./sideways.ts";
import { useBoxAnswer } from "./useBoxAnswer.ts";

type ScrollerProps = HTMLAttributes<HTMLElement> & {
  readonly tag: "div" | "pre" | "table";
  readonly onBox?: (box: HTMLElement | null) => void;
};

export function Scroller({ tag: Tag, onBox, ...attributes }: ScrollerProps) {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const canScroll = useBoxAnswer(box, scrollsSideways);
  const keepBox = useCallback(
    (node: HTMLElement | null) => {
      setBox(node);
      onBox?.(node);
    },
    [onBox],
  );
  return <Tag {...attributes} ref={keepBox} tabIndex={canScroll ? 0 : undefined} />;
}
