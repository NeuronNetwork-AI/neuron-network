import { useState } from "react";

export function useAttempt() {
  const [isTrying, setIsTrying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const attempt = async (work: () => Promise<void>) => {
    setIsTrying(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Something went wrong here.");
    } finally {
      setIsTrying(false);
    }
  };
  return { isTrying, problem, attempt };
}
