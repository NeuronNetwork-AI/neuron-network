import { useCallback, useState } from "react";
import type { RefObject } from "react";
import { ConnectButton } from "../wallet/ConnectButton.tsx";
import { BrandMark } from "./BrandMark.tsx";
import { HOME } from "./links.ts";
import type { MenuPage } from "./links.ts";
import { SiteLinks } from "./SiteLinks.tsx";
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
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className={isOpen ? "nav is-open" : "nav"}>
        <div className="wrap nav__in" ref={area}>
          <Brand />
          <MenuToggle isOpen={isOpen} button={opener} onPress={() => setOpen(!isOpen)} />
          <SiteLinks menuPage={menuPage} onChoose={close} />
          <ConnectButton />
        </div>
      </header>
    </>
  );
}
