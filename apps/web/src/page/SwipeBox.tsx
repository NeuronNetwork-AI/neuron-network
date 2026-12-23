import { useState } from "react";
import type { ReactNode } from "react";
import { Scroller } from "./Scroller.tsx";
import { isWiderThanBox } from "./sideways.ts";
import { useBoxAnswer } from "./useBoxAnswer.ts";

type SwipeBoxProps = {
  readonly kind: "scroll" | "diagram" | "diagram__scroll";
  readonly children: ReactNode;
};

export function SwipeBox({ kind, children }: SwipeBoxProps) {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [hasSwiped, setSwiped] = useState(false);
  const isWider = useBoxAnswer(box, isWiderThanBox);
  return (
    <>
      <p className="swipe" aria-hidden="true" hidden={hasSwiped || !isWider}>
        Swipe to see the rest →
      </p>
      <Scroller tag="div" className={kind} onBox={setBox} onScroll={() => setSwiped(true)}>
        {children}
      </Scroller>
    </>
  );
}
