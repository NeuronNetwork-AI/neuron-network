import { Backdrop } from "../backdrop/Backdrop.tsx";
import { Intro } from "../intro/Intro.tsx";
import { useIntro } from "../intro/useIntro.ts";
import { HomeFooter } from "./HomeFooter.tsx";
import { HomeHeader } from "./HomeHeader.tsx";
import { HomeMain } from "./HomeMain.tsx";
import { usePageMotion } from "./usePageMotion.ts";

export function HomeScreen() {
  const { phase, button, enter } = useIntro();
  const isInert = phase === "entry";
  usePageMotion();
  return (
    <>
      {phase !== "gone" && <Intro button={button} onEnter={enter} />}
      <a className="skip" href="#main" inert={isInert}>
        Skip to content
      </a>
      <Backdrop />
      <HomeHeader isInert={isInert} />
      <HomeMain isInert={isInert} />
      <HomeFooter isInert={isInert} />
    </>
  );
}
