import { useLayoutEffect, useRef } from "react";
import type { Desk } from "../../desk/Desk.ts";
import { useCloseFromBackdrop } from "../../../page/useCloseFromBackdrop.ts";
import { closeWindow } from "../../holder/passes.ts";
import { keepFreeModel } from "../../models/pickModel.ts";
import { Icon } from "../Icon.tsx";
import { usePart } from "../useDesk.ts";
import { WalletAbout } from "./WalletAbout.tsx";
import { WalletListView } from "./WalletListView.tsx";

function useShownDialog(isOpen: boolean) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element || element.open === isOpen) return;
    if (isOpen) element.showModal();
    else element.close();
  }, [isOpen]);
  useCloseFromBackdrop(dialog);
  return dialog;
}

function Status({ desk }: { readonly desk: Desk }) {
  const status = usePart(desk, (state) => state.walletWindow.status);
  const isError = usePart(desk, (state) => state.walletWindow.isStatusError);
  return (
    <p
      className={isError ? "wallet__status is-error" : "wallet__status"}
      role="status"
      aria-live="polite"
    >
      {status}
    </p>
  );
}

function Foot({ desk }: { readonly desk: Desk }) {
  const isShown = usePart(desk, (state) => state.walletWindow.showsFoot);
  const freeName = usePart(desk, (state) => state.walletWindow.about?.freeName);
  return (
    <p className="wallet__foot" hidden={!isShown}>
      {"No NEURON? "}
      <span>{freeName}</span>
      {" stays open to everyone. "}
      <button className="again" type="button" onClick={() => keepFreeModel(desk)}>
        Keep using it
      </button>
    </p>
  );
}

export function WalletDialog({ desk }: { readonly desk: Desk }) {
  const isOpen = usePart(desk, (state) => state.walletWindow.isOpen);
  const dialog = useShownDialog(isOpen);
  return (
    <dialog
      className="wallet"
      aria-labelledby="wallet-h"
      ref={dialog}
      onClose={() => closeWindow(desk)}
    >
      <div className="wallet__head">
        <span className="wallet__icon" aria-hidden="true">
          <svg>
            <use href="#i-wallet" />
          </svg>
        </span>
        <button
          className="icon-btn"
          type="button"
          aria-label="Close"
          onClick={() => closeWindow(desk)}
        >
          <Icon name="x" />
        </button>
      </div>
      <WalletAbout desk={desk} />
      <WalletListView desk={desk} />
      <Status desk={desk} />
      <Foot desk={desk} />
    </dialog>
  );
}
