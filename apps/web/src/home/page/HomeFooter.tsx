import { BrandMark } from "../../chrome/BrandMark.tsx";
import { X_ACCOUNT } from "../../chrome/links.ts";
import { ContractAddress, useThisYear } from "../../chrome/SiteFooter.tsx";
import { forgetEntered } from "../intro/entered.ts";
import { HOME_FOOTER } from "./homeLinks.ts";

export function HomeFooter({ isInert }: { readonly isInert: boolean }) {
  const year = useThisYear();
  return (
    <footer className="foot" inert={isInert}>
      <div className="wrap foot__in">
        <a className="brand brand--small" href="#top">
          <BrandMark />
          Neuron Network
        </a>
        <nav className="foot__links" aria-label="Footer">
          {HOME_FOOTER.map(({ label, href }) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
          <a href={X_ACCOUNT} rel="me noopener" aria-label="Neuron Network on X">
            X
          </a>
          <a href="/" onClick={forgetEntered}>
            Replay intro
          </a>
        </nav>
        <p>
          © <span>{year}</span> Neuron Network · Live on testnet
        </p>
        <ContractAddress />
      </div>
    </footer>
  );
}
