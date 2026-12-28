import { useEffect } from "react";
import { useServices } from "../../page/services.ts";
import { startStory } from "../story/startStory.ts";
import { useStage } from "./stage.ts";

export function useLiveStory(): void {
  const stage = useStage();
  const { server } = useServices();
  useEffect(() => {
    const { environment, signals, story } = stage;
    const open = environment.openFeed;
    if (!open) return undefined;
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    return startStory({ address: server.address, open, store: story, signals, isStill });
  }, [stage, server]);
}
