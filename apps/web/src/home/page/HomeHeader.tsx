import { BrandMark } from "../../chrome/BrandMark.tsx";
import { MENU_LINKS } from "../../chrome/links.ts";
import { MenuToggle, useMenu } from "../../chrome/SiteHeader.tsx";
import { ConnectButton } from "../../wallet/ConnectButton.tsx";

export function HomeHeader({ isInert }: { readonly isInert: boolean }) {
  const { isOpen, toggle, flip, close } = useMenu();
  return (
    <header className={isOpen ? "nav is-open" : "nav"} inert={isInert}>
      <div className="wrap nav__in">
        <a className="brand" href="#top" aria-label="Neuron Network home">
          <BrandMark />
          Neuron Network
        </a>
        <MenuToggle isOpen={isOpen} toggle={toggle} flip={flip} />
        <nav className="nav__menu" id="menu" aria-label="Main">
          {MENU_LINKS.map(({ label, href }) => (
            <a key={href} href={href} onClick={close}>
              {label}
            </a>
          ))}
          <ConnectButton />
        </nav>
      </div>
    </header>
  );
}
