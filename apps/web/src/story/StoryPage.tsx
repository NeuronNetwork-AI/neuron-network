import { SiteHeader } from "../chrome/SiteHeader.tsx";
import { UpdatingLine } from "../server/UpdatingLine.tsx";
import { CastSide } from "./cast/CastSide.tsx";
import { IntroBar } from "./IntroBar.tsx";
import { LiveLog } from "./log/LiveLog.tsx";
import { StatusLine } from "./StatusLine.tsx";
import { TakePart } from "./takePart/TakePart.tsx";
import { useRoom } from "./useRoom.ts";
import "../styles/index.css";
import "./story.css";

export function StoryPage() {
  const room = useRoom();
  return (
    <>
      <div className="app">
        <SiteHeader menuPage="story" section="Live story" />
        <main className="term" id="main">
          <h1 className="sr-only">The live story</h1>
          <CastSide room={room} />
          <section className="story" aria-label="The story">
            <IntroBar room={room} />
            <LiveLog room={room} />
            <TakePart desk={room.bar} />
          </section>
        </main>
        <StatusLine story={room.story} />
      </div>
      <UpdatingLine />
    </>
  );
}
