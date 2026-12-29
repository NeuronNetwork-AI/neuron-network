import { DEVNET } from "../network/endpoint.ts";
import type { FailureWords, Offer } from "../words/failureWords.ts";
import { useAround } from "./surroundings.ts";
import { Words } from "./Words.tsx";

function OfferButton({ offer }: { readonly offer: Offer }) {
  const { actions } = useAround();
  const className = `btn btn--small ${offer.primary ? "btn--primary" : "btn--secondary"}`;
  const href = offer.kind === "block" ? `#/block/${encodeURIComponent(offer.slot)}` : "#/";
  if (offer.kind === "block" || offer.kind === "home") {
    return (
      <a className={className} href={href}>
        {offer.label}
      </a>
    );
  }
  const retry = () => actions.retry();
  const toDevnet = () => actions.connectTo(DEVNET, "");
  return (
    <button type="button" className={className} onClick={offer.kind === "retry" ? retry : toDevnet}>
      {offer.label}
    </button>
  );
}

export function FailureNotice({ words }: { readonly words: FailureWords }) {
  const { headline, rest, offers, tech } = words;
  return (
    <div className="notice">
      <p>
        <strong>
          <Words parts={headline} />
        </strong>
        {rest}
      </p>
      <p className="notice__actions">
        {offers.map((offer) => (
          <OfferButton key={offer.label} offer={offer} />
        ))}
      </p>
      {tech.length > 0 && (
        <p className="notice__tech">
          <Words parts={tech} />
        </p>
      )}
    </div>
  );
}
