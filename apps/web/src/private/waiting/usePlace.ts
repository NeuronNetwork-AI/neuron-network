import { useState } from "react";
import type { Slip } from "../../../../../packages/private-question/ask/index.ts";
import type { Place } from "./waiting.ts";

export function usePlace() {
  const [canLeave, setCanLeave] = useState(false);
  const goBackTo = () => setCanLeave(true);
  const keepIn = (place: Place, slip: Slip) =>
    place.keep(slip).then(
      () => setCanLeave(true),
      () => setCanLeave(false),
    );
  const empty = async (place: Place) => {
    setCanLeave(false);
    await place.forget().catch(() => undefined);
  };
  return { canLeave, goBackTo, keepIn, empty };
}
