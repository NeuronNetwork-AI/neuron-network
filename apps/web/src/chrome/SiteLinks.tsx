import { ExploreMenu } from "./ExploreMenu.tsx";
import { GitHubMark } from "./GitHubMark.tsx";
import { GITHUB, PUMP_FUN, READING_LINKS, TERMINAL } from "./links.ts";
import type { MenuPage } from "./links.ts";
import { MenuLinkItem } from "./MenuLinkItem.tsx";
import { PumpFunMark } from "./PumpFunMark.tsx";

type SiteLinksProps = {
  readonly menuPage: MenuPage | undefined;
  readonly onChoose: () => void;
};

export function SiteLinks({ menuPage, onChoose }: SiteLinksProps) {
  return (
    <nav className="nav__menu" id="menu" aria-label="Main">
      <MenuLinkItem link={TERMINAL} menuPage={menuPage} onChoose={onChoose} />
      <ExploreMenu menuPage={menuPage} onChoose={onChoose} />
      {READING_LINKS.map((link) => (
        <MenuLinkItem key={link.page} link={link} menuPage={menuPage} onChoose={onChoose} />
      ))}
      <a className="nav__github" href={GITHUB} rel="me noopener" onClick={onChoose}>
        <GitHubMark />
        GitHub
      </a>
      <a className="nav__pump" href={PUMP_FUN} target="_blank" rel="noopener" onClick={onChoose}>
        <PumpFunMark />
        <span className="nav__pump-name">NEURON on pump.fun</span>
      </a>
    </nav>
  );
}
