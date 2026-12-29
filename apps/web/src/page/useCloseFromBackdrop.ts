import { useEffect } from "react";
import type { RefObject } from "react";

export function useCloseFromBackdrop(dialog: RefObject<HTMLDialogElement | null>): void {
  useEffect(() => {
    const element = dialog.current;
    const close = ({ target }: Event) => {
      if (target === element) element?.close();
    };
    element?.addEventListener("click", close);
    return () => element?.removeEventListener("click", close);
  }, [dialog]);
}
