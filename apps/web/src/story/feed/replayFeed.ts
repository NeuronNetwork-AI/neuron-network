import { isRecord } from "../../server/records.ts";
import { prefersLessMotion } from "../log/browserFrames.ts";
import { setAsks, setGuests } from "../takePart/barHears.ts";
import type { Link } from "./link.ts";
import { playRecording } from "./playRecording.ts";
import type { Player } from "./playRecording.ts";
import { loadRecording } from "./recording.ts";

const HEALTH = { path: "/feed/health", timeoutMs: 10_000 };

async function isFeedBack({ server }: Link): Promise<boolean> {
  try {
    const response = await server.read(HEALTH);
    const body: unknown = response.ok ? await response.json() : null;
    return isRecord(body) && body["status"] === "ok";
  } catch {
    return false;
  }
}

function watchForLive(link: Link, goLive: (link: Link) => void): void {
  const stop = link.timers.every(link.server.isLocal ? 5000 : 20_000, () => {
    void isFeedBack(link).then((isBack) => {
      if (!isBack || !link.isReplaying || link.timers.isStopped) return;
      stop();
      link.isReplaying = false;
      goLive(link);
    });
  });
}

function showOffline({ room, server }: Link): void {
  room.showStatus({ mode: null, label: "Offline" });
  room.empty();
  room.story.change({ cast: [] });
  room.say(
    server.isLocal
      ? "No live feed and no recording found (run npm run api)."
      : "The live feed is unavailable right now, and the recording didn't load. This page keeps trying.",
  );
}

function introFor({ server }: Link, day: string): string {
  return server.isLocal
    ? `No live feed on this computer (start npm run api). Replaying a session recorded on ${day}.`
    : `The live feed is unavailable right now, so this is a session recorded on ${day}.`;
}

function playerFor(link: Link, day: string): Player {
  const { room, timers, replays } = link;
  const isLatest = () => link.isReplaying && link.replays === replays;
  return {
    isPaced: !prefersLessMotion(),
    isPlaying: () => isLatest() && !timers.isStopped,
    wait: (ms) => timers.wait(ms),
    begin: () => {
      room.empty();
      room.say(introFor(link, day));
    },
    hear: (event) => room.hear(event),
    end: () => room.say("End of the recording. It starts again in 10 seconds."),
  };
}

export async function replayFeed(link: Link, goLive: (link: Link) => void): Promise<void> {
  link.isReplaying = true;
  link.replays += 1;
  const { replays } = link;
  setAsks(link.room.bar, null);
  link.room.story.change({ takesPicks: false });
  setGuests(link.room.bar, null);
  watchForLive(link, goLive);
  const recording = await loadRecording();
  const isOver = link.timers.isStopped || !link.isReplaying || link.replays !== replays;
  if (isOver) return;
  if (!recording) return showOffline(link);
  link.room.showStatus({ mode: "replay", label: `Replay of ${recording.day}` });
  await playRecording(recording.events, playerFor(link, recording.day));
}
