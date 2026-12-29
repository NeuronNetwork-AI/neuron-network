import type { ExploreLink, MenuLink, MenuPage } from "./links.ts";

type MenuLinkItemProps<Link> = {
  readonly link: Link;
  readonly menuPage: MenuPage | undefined;
  readonly onChoose: () => void;
};

const currentIf = (isCurrent: boolean) => (isCurrent ? "page" : undefined);

export function MenuLinkItem({ link, menuPage, onChoose }: MenuLinkItemProps<MenuLink>) {
  return (
    <a href={link.href} aria-current={currentIf(link.page === menuPage)} onClick={onChoose}>
      {link.label}
    </a>
  );
}

export function ExploreLinkItem({ link, menuPage, onChoose }: MenuLinkItemProps<ExploreLink>) {
  const { page, label, href, about, icon } = link;
  return (
    <a href={href} aria-current={currentIf(page === menuPage)} onClick={onChoose}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={icon} />
      </svg>
      <span className="nav__name">{label}</span>
      <span className="nav__about">{about}</span>
    </a>
  );
}
