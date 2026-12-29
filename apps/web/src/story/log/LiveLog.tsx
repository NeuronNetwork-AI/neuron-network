import type { Room } from "../feed/room.ts";
import { INITIAL_STORY } from "../state/storyState.ts";
import { useStored } from "../../state/useStored.ts";
import { StoryLog } from "./StoryLog.tsx";

export function LiveLog({ room }: { readonly room: Room }) {
  const entries = useStored(room.story, INITIAL_STORY, (state) => state.log);
  return <StoryLog entries={entries} follower={room.follower} />;
}
