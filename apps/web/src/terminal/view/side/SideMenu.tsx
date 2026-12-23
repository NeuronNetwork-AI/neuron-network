import { useEffect, useRef } from "react";
import type { Desk } from "../../desk/Desk.ts";
import { closeDrawer, setRail } from "../../desk/drawer.ts";
import { newConversation } from "../../desk/leave.ts";
import { isPhone } from "../../desk/media.ts";
import { openModels } from "../../desk/menu.ts";
import { Icon } from "../Icon.tsx";
import { listens } from "../listens.ts";
import { usePart } from "../useDesk.ts";
import { Recents } from "./Recents.tsx";
import { SideEnd } from "./SideEnd.tsx";

function useFocusOnOpen(desk: Desk) {
  const newButton = useRef<HTMLButtonElement>(null);
  const isOpen = usePart(desk, (state) => state.isDrawerOpen);
  useEffect(() => {
    if (!isOpen) return undefined;
    const frame = requestAnimationFrame(() => newButton.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);
  return newButton;
}

function Brand({ desk }: { readonly desk: Desk }) {
  const isRail = usePart(desk, (state) => state.isRail);
  const fold = () => (isPhone() ? closeDrawer(desk, true) : setRail(desk, !isRail));
  return (
    <div className="side__top">
      <a className="side__brand" href="/" aria-label="Neuron Network, home page">
        <img src="/brand/neuron-mark.png" width="215" height="202" alt="" />
        <span className="side__word">Neuron Network</span>
      </a>
      <button
        className="icon-btn side__fold"
        type="button"
        aria-controls="side"
        aria-expanded={!isRail}
        aria-label={isRail ? "Show the menu" : "Hide the menu"}
        onClick={fold}
      >
        <Icon name="panel" />
      </button>
    </div>
  );
}

function Pages({ desk }: { readonly desk: Desk }) {
  return (
    <nav className="side__nav" aria-label="Pages">
      <button type="button" data-open-models aria-label="Models" onClick={() => openModels(desk)}>
        <Icon name="layers" />
        <span className="side__text">Models</span>
      </button>
      <a href="/story/" aria-label="Live story">
        <Icon name="book" />
        <span className="side__text">Live story</span>
      </a>
      <a href="/explorer/" aria-label="Explorer">
        <Icon name="blocks" />
        <span className="side__text">Explorer</span>
      </a>
    </nav>
  );
}

export function SideMenu({ desk }: { readonly desk: Desk }) {
  const newButton = useFocusOnOpen(desk);
  const closeOnLink = ({ target }: MouseEvent) => {
    if (target instanceof Element && target.closest("a")) closeDrawer(desk);
  };
  return (
    <aside
      className="side"
      id="side"
      aria-label="Terminal menu"
      ref={listens("click", closeOnLink)}
    >
      <Brand desk={desk} />
      <button
        className="side__new"
        type="button"
        ref={newButton}
        onClick={() => newConversation(desk)}
      >
        <span className="side__plus" aria-hidden="true">
          <svg>
            <use href="#i-plus" />
          </svg>
        </span>
        <span className="side__text">New conversation</span>
      </button>
      <Pages desk={desk} />
      <Recents desk={desk} />
      <SideEnd desk={desk} />
    </aside>
  );
}
