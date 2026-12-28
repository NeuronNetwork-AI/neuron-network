import { useCallback, useRef, useState } from "react";
import type { FocusEvent, PointerEvent } from "react";
import { useDismiss } from "./useDismiss.ts";

export function useExplore() {
  const [isOpen, setOpen] = useState(false);
  const isUnderMouse = useRef(false);
  const close = useCallback(() => setOpen(false), []);
  const { area, opener } = useDismiss<HTMLButtonElement>(isOpen, close);

  const followMouse = (isInside: boolean) => (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    isUnderMouse.current = isInside;
    setOpen(isInside);
  };
  const closeWhenLeft = ({ currentTarget, relatedTarget }: FocusEvent) => {
    if (relatedTarget instanceof Node && !currentTarget.contains(relatedTarget)) close();
  };
  const press = () => setOpen(isUnderMouse.current || !isOpen);

  const areaProps = {
    ref: area,
    onBlur: closeWhenLeft,
    onPointerEnter: followMouse(true),
    onPointerLeave: followMouse(false),
  };
  return { isOpen, close, opener, press, areaProps };
}
