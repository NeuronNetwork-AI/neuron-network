import { EXPLORE_LINKS } from "./links.ts";
import type { MenuPage } from "./links.ts";
import { ExploreLinkItem } from "./MenuLinkItem.tsx";
import { useExplore } from "./useExplore.ts";

type ExploreMenuProps = {
  readonly menuPage: MenuPage | undefined;
  readonly onChoose: () => void;
};

export function ExploreMenu({ menuPage, onChoose }: ExploreMenuProps) {
  const { isOpen, close, opener, press, areaProps } = useExplore();
  const holdsThisPage = EXPLORE_LINKS.some(({ page }) => page === menuPage);
  const choose = () => {
    close();
    onChoose();
  };
  return (
    <div className="nav__explore" {...areaProps}>
      <button
        className={holdsThisPage ? "nav__opener is-current" : "nav__opener"}
        type="button"
        aria-expanded={isOpen}
        aria-controls="explore"
        ref={opener}
        onClick={press}
      >
        Explore
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m7 10 5 5 5-5" />
        </svg>
      </button>
      <div className={isOpen ? "nav__panel is-open" : "nav__panel"} id="explore">
        {EXPLORE_LINKS.map((link) => (
          <ExploreLinkItem key={link.page} link={link} menuPage={menuPage} onChoose={choose} />
        ))}
      </div>
    </div>
  );
}
