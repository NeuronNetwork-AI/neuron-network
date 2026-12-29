import { createContext, useContext } from "react";
import type { Actions } from "../session/actions.ts";
import type { Surroundings } from "../session/screen.ts";

export type Around = Surroundings & { readonly actions: Actions };

export const AroundContext = createContext<Around | null>(null);

export function useAround(): Around {
  const around = useContext(AroundContext);
  if (!around) throw new Error("this part is drawn outside a screen");
  return around;
}

export function sectionIds(first: number): () => string {
  let drawn = first;
  return () => {
    drawn += 1;
    return `s${drawn}`;
  };
}
