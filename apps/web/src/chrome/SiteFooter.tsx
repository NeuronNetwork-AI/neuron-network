import { useSyncExternalStore } from "react";
import { BrandMark } from "./BrandMark.tsx";
import { CONTRACT_ADDRESS } from "./contractAddress.ts";
import { CopyButton } from "./CopyButton.tsx";
import { FOOTER_LINKS, HOME, OFFICIAL_LINKS, X_ACCOUNT } from "./links.ts";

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
      <a href={X_ACCOUNT} rel="me noopener" aria-label="Neuron Network on X">
        X
      </a>
    </nav>
  );
}

export function ContractAddress() {
  return (
    <p className="foot__ca">
      NEURON contract address <code>{CONTRACT_ADDRESS}</code> <CopyButton text={CONTRACT_ADDRESS} />{" "}
      <a href={OFFICIAL_LINKS}>Official links</a>
    </p>
  );
}

export function useThisYear(): string {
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
        <p>{`© ${year} Neuron Network · Live on testnet`}</p>
        <ContractAddress />
      </div>
    </footer>
  );
}
