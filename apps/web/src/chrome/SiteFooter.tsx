import { useSyncExternalStore } from "react";
import { BrandMark } from "./BrandMark.tsx";
import { CopyButton } from "./CopyButton.tsx";
import { FOOTER_LINKS, HOME, OFFICIAL_LINKS, X_ACCOUNT } from "./links.ts";

const CONTRACT_ADDRESS = "9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump";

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

function ContractAddress() {
  return (
    <p className="foot__ca">
      NEURON contract address <code>{CONTRACT_ADDRESS}</code> <CopyButton text={CONTRACT_ADDRESS} />{" "}
      <a href={OFFICIAL_LINKS}>Official links</a>
    </p>
  );
}

export function SiteFooter() {
  const year = useSyncExternalStore(neverChanges, thisYear, () => "");
  return (
    <footer className="foot">
      <div className="wrap foot__in">
        <a className="brand brand--small" href={HOME}>
          <BrandMark />
          Neuron Network
        </a>
        <FooterLinks />
        <p>{`© ${year} Neuron Network · In development`}</p>
        <ContractAddress />
      </div>
    </footer>
  );
}
