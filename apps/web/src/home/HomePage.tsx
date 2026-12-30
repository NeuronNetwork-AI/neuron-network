import { useState } from "react";
import { browserEnvironment } from "./environment.ts";
import type { Environment } from "./environment.ts";
import { createStage } from "./page/createStage.ts";
import { HomeScreen } from "./page/HomeScreen.tsx";
import { StageContext } from "./page/stage.ts";
import "../styles/index.css";
import "./styles/index.css";

type HomePageProps = {
  readonly environment?: () => Environment;
};

export function HomePage({ environment = browserEnvironment }: HomePageProps) {
  const [stage] = useState(() => createStage(environment()));
  return (
    <StageContext value={stage}>
      <HomeScreen />
    </StageContext>
  );
}
