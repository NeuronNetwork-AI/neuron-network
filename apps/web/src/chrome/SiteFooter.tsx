import { useSyncExternalStore } from "react";
import { BrandMark } from "./BrandMark.tsx";
import { ContractAddress } from "./ContractAddress.tsx";
import { FOOTER_LINKS, GITHUB, HOME, X_ACCOUNT } from "./links.ts";

const neverChanges = () => () => undefined;
const thisYear = () => String(new Date().getFullYear());

function FooterLinks() {
  return (
    <nav className="foot__links" aria-label="Footer">
      {FOOTER_LINKS.map(({ label, href }) => (
        <a key={href} href={href}>
          {label}
        </a>
      ))}
      <a href={GITHUB} rel="me noopener">
        GitHub
      </a>
      <a href={X_ACCOUNT} rel="me noopener" aria-label="Neuron Network on X">
        X
      </a>
    </nav>
  );
}

function useThisYear(): string {
  return useSyncExternalStore(neverChanges, thisYear, () => "");
}

export function SiteFooter() {
  const year = useThisYear();
  return (
    <footer className="foot">
      <div className="wrap foot__in">
        <a className="brand brand--small" href={HOME}>
          <BrandMark />
          Neuron Network
        </a>
        <FooterLinks />
        <ContractAddress />
        <p className="foot__legal">{`© ${year} Neuron Network. Live on testnet.`}</p>
      </div>
    </footer>
  );
}
