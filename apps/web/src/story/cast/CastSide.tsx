import type { Room } from "../feed/room.ts";
import { INITIAL_STORY } from "../state/storyState.ts";
import { useStored } from "../../state/useStored.ts";
import { INITIAL_BAR } from "../takePart/barState.ts";
import { CastPanel } from "./CastPanel.tsx";

export function CastSide({ room }: { readonly room: Room }) {
  const cast = useStored(room.story, INITIAL_STORY, (state) => state.cast);
  const readers = useStored(room.story, INITIAL_STORY, (state) => state.readers);
  const me = useStored(room.bar, INITIAL_BAR, (state) => state.me?.address ?? null);
  return <CastPanel cast={cast} readers={readers} me={me} />;
}
