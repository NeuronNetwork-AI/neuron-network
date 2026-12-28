import { Fragment, useEffect, useRef } from "react";
import { CloseButton } from "../page/CloseButton.tsx";
import type { Fact } from "./operatorFacts.ts";
import { useCloseFromBackdrop } from "../page/useCloseFromBackdrop.ts";
import { shortKey } from "./wording.ts";

export type OpenedOperator = {
  readonly key: string;
  readonly job: string;
  readonly facts: readonly Fact[];
};

export function OperatorInfo({ opened }: { readonly opened: OpenedOperator | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (opened) dialog.current?.showModal();
  }, [opened]);
  useCloseFromBackdrop(dialog);
  return (
    <dialog className="opinfo glass" aria-labelledby="opinfo-h" ref={dialog}>
      <div className="join__head">
        <div>
          <h2 id="opinfo-h" className="opinfo__h">
            {opened && shortKey(opened.key)}
          </h2>
          <p className="opinfo__job">{opened?.job}</p>
        </div>
        <CloseButton onClose={() => dialog.current?.close()} />
      </div>
      <p className="opinfo__key">{opened?.key}</p>
      <dl className="opinfo__facts">
        {opened?.facts.map(([name, value]) => (
          <Fragment key={name}>
            <dt className="">{name}</dt>
            <dd className="">{value}</dd>
          </Fragment>
        ))}
      </dl>
    </dialog>
  );
}
