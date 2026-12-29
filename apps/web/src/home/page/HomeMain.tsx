import { memo } from "react";
import { Opening } from "../opening/Opening.tsx";
import { Faq } from "./Faq.tsx";
import { Follow } from "./Follow.tsx";
import { Join } from "./Join.tsx";
import { LiveSection } from "./LiveSection.tsx";
import { OpenSource } from "./OpenSource.tsx";
import { Proof } from "./Proof.tsx";
import { Where } from "./Where.tsx";

export const HomeMain = memo(function HomeMain() {
  return (
    <main id="main">
      <Opening />
      <LiveSection />
      <Join />
      <Proof />
      <OpenSource />
      <Where />
      <Follow />
      <Faq />
    </main>
  );
});
