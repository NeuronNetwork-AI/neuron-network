import { num, shortened } from "../format/numbers.ts";
import { useAround } from "./surroundings.ts";

export const addressHref = (address: string) => `#/address/${encodeURIComponent(address)}`;

export function AddressAnchor({ address, text }: { address: string; text: string }) {
  return (
    <a className="mono" href={addressHref(address)} title={address}>
      {text}
    </a>
  );
}

export function AddressLink({ address }: { readonly address: string | undefined }) {
  const { directory } = useAround();
  if (!address) return "—";
  return <AddressAnchor address={address} text={directory.label(address) || shortened(address)} />;
}

export function FullAddressLink({ address }: { readonly address: string }) {
  const label = useAround().directory.label(address);
  if (!address) return "—";
  return (
    <>
      <AddressAnchor address={address} text={address} />
      {label && (
        <>
          {" "}
          <span className="pill pill--muted">{label}</span>
        </>
      )}
    </>
  );
}

export function BlockAnchor({ slot, text }: { slot: number; text: string }) {
  return (
    <a className="mono" href={`#/block/${encodeURIComponent(slot)}`}>
      {text}
    </a>
  );
}

export function BlockLink({ slot }: { readonly slot: number | undefined }) {
  if (slot === undefined) return "—";
  return <BlockAnchor slot={slot} text={num(slot)} />;
}

export function TxAnchor({ signature, text }: { signature: string; text: string }) {
  return (
    <a className="mono" href={`#/tx/${encodeURIComponent(signature)}`} title={signature}>
      {text}
    </a>
  );
}

export function TxLink({ signature, kept = 6 }: { signature: string; kept?: number }) {
  return <TxAnchor signature={signature} text={shortened(signature, kept)} />;
}
