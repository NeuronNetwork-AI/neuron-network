import { DetailsSwitch } from "./DetailsSwitch.tsx";
import type { Room } from "./feed/room.ts";
import { IntroText } from "./IntroText.tsx";

export function IntroBar({ room }: { readonly room: Room }) {
  return (
    <div className="story__bar">
      <IntroText room={room} />
      <div className="story__tools">
        <DetailsSwitch follower={room.follower} />
        <a className="btn btn--secondary btn--small" href="/explorer/?network=live">
          Explorer <span aria-hidden="true">↗</span>
        </a>
      </div>
    </div>
  );
}
