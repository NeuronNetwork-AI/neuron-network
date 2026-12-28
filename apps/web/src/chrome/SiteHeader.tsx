import { useCallback, useState } from "react";
import type { RefObject } from "react";
import { ConnectButton } from "../wallet/ConnectButton.tsx";
import { BrandMark } from "./BrandMark.tsx";
import { ExploreMenu } from "./ExploreMenu.tsx";
import { GitHubMark } from "./GitHubMark.tsx";
import { GITHUB, HOME, PUMP_FUN, READING_LINKS, TERMINAL } from "./links.ts";
import type { MenuPage } from "./links.ts";
import { MenuLinkItem } from "./MenuLinkItem.tsx";
import { PumpFunMark } from "./PumpFunMark.tsx";
import { useDismiss } from "./useDismiss.ts";

function Brand() {
  return (
    <a className="brand" href={HOME} aria-label="Neuron Network, home page">
      <BrandMark />
      <span>Neuron Network</span>
    </a>
  );
}

type MenuToggleProps = {
  readonly isOpen: boolean;
  readonly button: RefObject<HTMLButtonElement | null>;
  readonly onPress: () => void;
};

function MenuToggle({ isOpen, button, onPress }: MenuToggleProps) {
  return (
    <button
      className="nav__toggle"
      type="button"
      aria-expanded={isOpen}
      aria-controls="menu"
      ref={button}
      onClick={onPress}
    >
      <span className="sr-only">Menu</span>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={isOpen ? "M6 6l12 12M18 6 6 18" : "M4 8h16M4 16h16"} />
      </svg>
    </button>
  );
}

export function SiteHeader({ menuPage }: { readonly menuPage?: MenuPage }) {
  const [isOpen, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const { area, opener } = useDismiss<HTMLButtonElement>(isOpen, close);
  const itemProps = { menuPage, onChoose: close };
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className={isOpen ? "nav is-open" : "nav"}>
        <div className="wrap nav__in" ref={area}>
          <Brand />
          <MenuToggle isOpen={isOpen} button={opener} onPress={() => setOpen(!isOpen)} />
          <nav className="nav__menu" id="menu" aria-label="Main">
            <MenuLinkItem link={TERMINAL} {...itemProps} />
            <ExploreMenu {...itemProps} />
            {READING_LINKS.map((link) => (
              <MenuLinkItem key={link.page} link={link} {...itemProps} />
            ))}
            <a className="nav__github" href={GITHUB} rel="me noopener" onClick={close}>
              <GitHubMark />
              GitHub
            </a>
            <a className="nav__pump" href={PUMP_FUN} target="_blank" rel="noopener" onClick={close}>
              <PumpFunMark />
              <span className="nav__pump-name">NEURON on pump.fun</span>
            </a>
          </nav>
          <ConnectButton />
        </div>
      </header>
    </>
  );
}
