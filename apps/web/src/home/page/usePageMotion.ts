import { useEffect } from "react";
import { useServices } from "../../page/services.ts";
import { startStory } from "../story/startStory.ts";
import { trackScrollProgress } from "./scrollProgress.ts";
import { useStage } from "./stage.ts";

export function usePageMotion(): void {
  const stage = useStage();
  const { server } = useServices();
  useEffect(() => {
    const { environment, signals, story } = stage;
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stops = [stage.download().start(), trackScrollProgress(environment)];
    const open = environment.openFeed;
    if (open) {
      const feed = { address: server.address, open, store: story, signals, isStill };
      stops.push(startStory(feed));
    }
    return () => stops.forEach((stop) => stop());
  }, [stage, server]);
}
