import { SiteFooter } from "../../chrome/SiteFooter.tsx";
import { SiteHeader } from "../../chrome/SiteHeader.tsx";
import { HomeMain } from "./HomeMain.tsx";
import { useLiveStory } from "./useLiveStory.ts";

export function HomeScreen() {
  useLiveStory();
  return (
    <>
      <SiteHeader />
      <HomeMain />
      <SiteFooter />
    </>
  );
}
