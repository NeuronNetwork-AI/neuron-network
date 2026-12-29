import { useEffect, useState } from "react";
import type { LeftQuestion, Waiting } from "./waiting/waiting.ts";

export function useLeftQuestion(waiting: Waiting) {
  const [left, setLeft] = useState<LeftQuestion | null>(null);
  useEffect(() => {
    waiting.find().then(
      (found) => found && setLeft(found),
      () => undefined,
    );
  }, [waiting]);
  const take = () => {
    setLeft(null);
    return left;
  };
  return { left, take };
}
