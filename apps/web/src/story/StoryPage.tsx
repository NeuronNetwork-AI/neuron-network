import { useMemo } from "react";
import { SiteHeader } from "../chrome/SiteHeader.tsx";
import { DustBackdrop } from "../dust/backdrop/DustBackdrop.tsx";
import { DustThread } from "../dust/DustThread.tsx";
import { UpdatingLine } from "../server/UpdatingLine.tsx";
import { lineEnds } from "./lineEnds.ts";
import { LiveLog } from "./log/LiveLog.tsx";
import { StatusLine } from "./StatusLine.tsx";
import { StorySide } from "./StorySide.tsx";
import { TakePart } from "./takePart/TakePart.tsx";
import { useRoom } from "./useRoom.ts";
import "../styles/index.css";
import "./story.css";

export function StoryPage() {
  const room = useRoom();
  const fireOn = useMemo(() => lineEnds(room.story), [room]);
  return (
    <>
      <DustBackdrop />
      <div className="app">
        <SiteHeader menuPage="story" />
        <main className="wrap term" id="main">
          <StorySide room={room} />
          <section className="story" aria-label="The story">
            <LiveLog room={room} />
            <DustThread fireOn={fireOn} />
            <TakePart desk={room.bar} />
          </section>
        </main>
        <StatusLine story={room.story} />
      </div>
      <UpdatingLine />
    </>
  );
}
