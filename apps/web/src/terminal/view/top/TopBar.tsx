import type { Desk } from "../../desk/Desk.ts";
import { openDrawer } from "../../desk/drawer.ts";
import { newConversation } from "../../desk/leave.ts";
import { Icon } from "../Icon.tsx";
import { usePart } from "../useDesk.ts";
import { PickButton } from "./PickButton.tsx";
import { liveClass, LIVE_LABELS } from "./liveLabel.ts";
import { TopTitle } from "./TopTitle.tsx";

export function TopBar({ desk }: { readonly desk: Desk }) {
  const link = usePart(desk, (state) => state.link);
  const isDrawerOpen = usePart(desk, (state) => state.isDrawerOpen);
  return (
    <header className="top">
      <button
        className="icon-btn top__menu"
        type="button"
        aria-controls="side"
        aria-expanded={isDrawerOpen}
        aria-label="Open the menu"
        ref={desk.holdMenuButton}
        onClick={() => openDrawer(desk)}
      >
        <Icon name="menu" />
      </button>
      <TopTitle desk={desk} />
      <PickButton desk={desk} place="top">
        <span className={liveClass("top__live", link)}>
          <i aria-hidden="true" />
          <span>{LIVE_LABELS[link]}</span>
        </span>
      </PickButton>
      <span className="top__gap" />
      <span className={liveClass("live-mark", link)}>
        <i aria-hidden="true" />
        <span>{LIVE_LABELS[link]}</span>
      </span>
      <button
        className="icon-btn top__new"
        type="button"
        aria-label="New conversation"
        onClick={() => newConversation(desk)}
      >
        <Icon name="pen" />
      </button>
    </header>
  );
}
