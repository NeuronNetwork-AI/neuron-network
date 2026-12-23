import { memo } from "react";
import { Journey } from "../zoom/Journey.tsx";
import { Faq } from "./Faq.tsx";
import { Follow } from "./Follow.tsx";
import { Join } from "./Join.tsx";
import { LiveSection } from "./LiveSection.tsx";
import { Proof } from "./Proof.tsx";
import { Where } from "./Where.tsx";

export const HomeMain = memo(function HomeMain({ isInert }: { readonly isInert: boolean }) {
  return (
    <main id="main" inert={isInert}>
      <Journey />
      <LiveSection />
      <Join />
      <Proof />
      <Where />
      <Follow />
      <Faq />
    </main>
  );
});
