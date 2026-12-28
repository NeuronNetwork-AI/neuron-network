import { GITHUB } from "../../../chrome/links.ts";
import type { Desk } from "../../desk/Desk.ts";
import { closeDrawer } from "../../desk/drawer.ts";
import { newConversation } from "../../desk/leave.ts";
import { openModels } from "../../desk/menu.ts";
import { Icon } from "../Icon.tsx";
import { listens } from "../listens.ts";
import { Recents } from "./Recents.tsx";
import { SideLink } from "./SideRow.tsx";
import { WalletRows } from "./WalletRows.tsx";

function Pages({ desk }: { readonly desk: Desk }) {
  return (
    <nav className="side__group" aria-label="Pages">
      <button className="side__row" type="button" data-open-models onClick={() => openModels(desk)}>
        <span className="side__text">Models</span>
      </button>
      <SideLink href="/story/">Live story</SideLink>
      <SideLink href="/explorer/">Explorer</SideLink>
      <SideLink href={GITHUB} rel="me noopener">
        GitHub
      </SideLink>
    </nav>
  );
}

export function SideMenu({ desk }: { readonly desk: Desk }) {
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
      <a className="side__brand" href="/" aria-label="Neuron Network, home page">
        Neuron Network
      </a>
      <button className="side__new" type="button" onClick={() => newConversation(desk)}>
        New conversation
        <Icon name="plus" />
      </button>
      <Pages desk={desk} />
      <Recents desk={desk} />
      <WalletRows desk={desk} />
      <p className="side__links">
        <a href="/docs/llm.html">How it works</a>
        <a href="/licenses/NOTICE.txt">Notices</a>
      </p>
    </aside>
  );
}
