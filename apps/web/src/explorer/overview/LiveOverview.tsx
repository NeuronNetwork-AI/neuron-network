import type { LiveScreen } from "../session/screen.ts";
import { showsLatestLine } from "../session/drawLive.ts";
import { activityOf } from "./blocks.ts";
import { BlockTable } from "./BlockTable.tsx";
import { Cast } from "./Cast.tsx";
import { LatestLine } from "./LatestLine.tsx";
import { LiveLayout } from "./LiveLayout.tsx";
import { NowBox } from "./NowBox.tsx";
import { Pulse } from "./Pulse.tsx";
import { StoryLines } from "./StoryLines.tsx";

export function LiveOverview({ chain, read, lastTime, phaseTable, fresh }: LiveScreen) {
  const activity = activityOf(chain, read);
  const { last } = activity;
  const made =
    last && showsLatestLine(chain, read)
      ? (id: string) => <LatestLine id={id} chain={chain} turn={last} table={phaseTable} />
      : undefined;
  return (
    <LiveLayout
      lane={chain.lane}
      shared={chain.shared}
      pulse={<Pulse chain={chain} read={read} activity={activity} />}
      now={<NowBox chain={chain} read={read} activity={activity} lastTime={lastTime} />}
      cards={<Cast chain={chain} writer={activity.writer} />}
      story={<StoryLines chain={chain} fresh={fresh} />}
      blocks={<BlockTable chain={chain} read={read} activity={activity} fresh={fresh} />}
      made={made}
    />
  );
}
