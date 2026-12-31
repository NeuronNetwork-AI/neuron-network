import type { Receipt } from "../../desk/state.ts";
import { Builders } from "./Builders.tsx";
import { placeOf } from "./facts.ts";
import { ReceiptLinks } from "./ReceiptLinks.tsx";
import { Steps } from "./Steps.tsx";

export function ReceiptBody({ receipt }: { readonly receipt: Receipt }) {
  const { reply, name } = receipt;
  const place = placeOf(reply);
  return (
    <>
      <p className="receipt__lede">
        {
          "Your message and this reply were written to Neuron Network's testnet. Anyone can look them up in the Explorer."
        }
      </p>
      <Steps reply={reply} name={name} />
      <Builders reply={reply} name={name} />
      {place !== null && <ReceiptLinks place={place} />}
    </>
  );
}
