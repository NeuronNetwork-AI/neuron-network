import { useEffect, useRef, useState } from "react";
import { ConnectButton } from "../wallet/ConnectButton.tsx";
import { BrandMark } from "./BrandMark.tsx";
import { HOME, MENU_LINKS } from "./links.ts";
import type { MenuPage } from "./links.ts";

type SiteHeaderProps = {
  readonly menuPage?: MenuPage;
  readonly section?: string;
};

function Brand({ section }: Pick<SiteHeaderProps, "section">) {
  const name = section ? `Neuron Network ${section}` : "Neuron Network";
  return (
    <a className="brand" href={HOME} aria-label={`${name}, home page`}>
      <BrandMark />
      <span>Neuron Network</span>
      {section && (
        <>
          {" "}
          <span className="brand__sub">{section}</span>
        </>
      )}
    </a>
  );
}

type MenuLinksProps = Pick<SiteHeaderProps, "menuPage"> & {
  readonly onChoose: () => void;
};

function MenuLinks({ menuPage, onChoose }: MenuLinksProps) {
  return MENU_LINKS.map(({ page, label, href }) => (
    <a
      key={page}
      href={href}
      aria-current={page === menuPage ? "page" : undefined}
      onClick={onChoose}
    >
      {label}
    </a>
  ));
}

export function useMenu() {
  const [isOpen, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isOpen) return undefined;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [isOpen]);
  return { isOpen, toggle, flip: () => setOpen(!isOpen), close: () => setOpen(false) };
}

type Menu = ReturnType<typeof useMenu>;

export function MenuToggle({ isOpen, toggle, flip }: Omit<Menu, "close">) {
  return (
    <button
      className="nav__toggle"
      type="button"
      aria-expanded={isOpen}
      aria-controls="menu"
      ref={toggle}
      onClick={flip}
    >
      <span className="sr-only">Menu</span>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 7h16M4 12h16M4 17h16" />
      </svg>
    </button>
  );
}

export function SiteHeader({ menuPage, section }: SiteHeaderProps) {
  const { isOpen, toggle, flip, close } = useMenu();
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className={isOpen ? "nav is-open" : "nav"}>
        <div className="wrap nav__in">
          <Brand {...(section && { section })} />
          <MenuToggle isOpen={isOpen} toggle={toggle} flip={flip} />
          <nav className="nav__menu" id="menu" aria-label="Main">
            <MenuLinks {...(menuPage && { menuPage })} onChoose={close} />
            <ConnectButton />
          </nav>
        </div>
      </header>
    </>
  );
}
