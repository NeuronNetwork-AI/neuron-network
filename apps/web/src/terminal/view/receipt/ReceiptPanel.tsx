import { useEffect, useRef } from "react";
import { CloseButton } from "../../../page/CloseButton.tsx";
import type { Desk } from "../../desk/Desk.ts";
import { closeReceipt } from "../../desk/receiptActions.ts";
import { usePart } from "../useDesk.ts";
import { ReceiptBody } from "./ReceiptBody.tsx";

function useFocusedHeading(opening: number | undefined) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (opening !== undefined) heading.current?.focus();
  }, [opening]);
  return heading;
}

export function ReceiptPanel({ desk }: { readonly desk: Desk }) {
  const receipt = usePart(desk, (state) => state.receipt);
  const heading = useFocusedHeading(receipt?.opening);
  return (
    <aside className="receipt" id="receipt" aria-labelledby="receipt-h" hidden={!receipt}>
      <div className="receipt__head">
        <h2 id="receipt-h" tabIndex={-1} ref={heading}>
          What happened on chain
        </h2>
        <CloseButton onClose={() => closeReceipt(desk, true)} />
      </div>
      <div className="receipt__body">
        {receipt && <ReceiptBody key={receipt.opening} receipt={receipt} />}
      </div>
    </aside>
  );
}
