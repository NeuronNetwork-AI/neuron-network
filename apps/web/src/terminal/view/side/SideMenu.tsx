import { EXPLORE_LINKS, GITHUB, HOME, PUMP_FUN, READING_LINKS } from "../../../chrome/links.ts";
import type { Desk } from "../../desk/Desk.ts";
import { closeDrawer } from "../../desk/drawer.ts";
import { newConversation } from "../../desk/leave.ts";
import { Icon } from "../Icon.tsx";
import { listens } from "../listens.ts";
import { Recents } from "./Recents.tsx";
import { SideLink } from "./SideRow.tsx";
import { WalletRows } from "./WalletRows.tsx";

const SITE_PAGES = [...EXPLORE_LINKS, ...READING_LINKS];

function Pages() {
  return (
    <nav className="side__pages" aria-label="Pages">
      <SideLink href={HOME}>Home</SideLink>
      {SITE_PAGES.map(({ page, label, href }) => (
        <SideLink key={page} href={href}>
          {label}
        </SideLink>
      ))}
      <SideLink href={GITHUB} rel="me noopener">
        GitHub
      </SideLink>
      <SideLink href={PUMP_FUN} rel="noopener" target="_blank">
        pump.fun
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
      <a className="side__brand" href={HOME} aria-label="Neuron Network, home page">
        Neuron Network
      </a>
      <button className="side__new" type="button" onClick={() => newConversation(desk)}>
        New conversation
        <Icon name="plus" />
      </button>
      <Recents desk={desk} />
      <div className="side__end">
        <WalletRows desk={desk} />
        <Pages />
        <p className="side__links">
          <a href="/docs/llm.html">How it works</a>
          <a href="/licenses/NOTICE.txt">Notices</a>
        </p>
      </div>
    </aside>
  );
}
