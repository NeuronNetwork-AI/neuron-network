import { SiteFooter } from "../../chrome/SiteFooter.tsx";
import { SiteHeader } from "../../chrome/SiteHeader.tsx";
import { DustBackdrop } from "../../dust/backdrop/DustBackdrop.tsx";
import { HomeMain } from "./HomeMain.tsx";
import { useLiveStory } from "./useLiveStory.ts";

export function HomeScreen() {
  useLiveStory();
  return (
    <>
      <DustBackdrop />
      <SiteHeader />
      <HomeMain />
      <SiteFooter />
    </>
  );
}
