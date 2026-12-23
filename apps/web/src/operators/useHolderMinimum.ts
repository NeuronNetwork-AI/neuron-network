import { useEffect, useState } from "react";
import { useServices } from "../page/services.ts";
import { loadHolderRule, minimumText } from "./holderRule.ts";

export function useHolderMinimum(): string | null {
  const { server } = useServices();
  const [minimum, setMinimum] = useState<string | null>(null);
  useEffect(() => {
    void loadHolderRule(server).then((rule) => {
      if (rule) setMinimum(minimumText(rule, Date.now()));
    });
  }, [server]);
  return minimum;
}
