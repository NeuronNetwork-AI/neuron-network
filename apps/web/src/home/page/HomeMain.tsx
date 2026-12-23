import { memo } from "react";
import { Marquee } from "../bands/Marquee.tsx";
import { StoryMarquee } from "../bands/StoryMarquee.tsx";
import { Journey } from "../zoom/Journey.tsx";
import { Faq } from "./Faq.tsx";
import { Follow } from "./Follow.tsx";
import { LiveSection } from "./LiveSection.tsx";
import { PINK_WORDS, STATEMENT_WORDS } from "./marqueeWords.ts";
import { Proof } from "./Proof.tsx";
import { WalletCheckup, WhereStoryRuns } from "./Where.tsx";

export const HomeMain = memo(function HomeMain({ isInert }: { readonly isInert: boolean }) {
  return (
    <main id="main" inert={isInert}>
      <Journey />
      <Marquee kind="statement" speed={52} words={STATEMENT_WORDS} />
      <LiveSection />
      <WhereStoryRuns />
      <WalletCheckup />
      <Marquee kind="pink" speed={60} direction={1} words={PINK_WORDS} />
      <Proof />
      <StoryMarquee />
      <Follow />
      <Faq />
    </main>
  );
});
