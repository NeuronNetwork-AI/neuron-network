import type { ReactNode } from "react";
import type { Desk } from "../../desk/Desk.ts";
import type { PickButton as Place } from "../../desk/state.ts";
import { chosenModel } from "../../models/choice.ts";
import { toggleModels } from "../../models/pickModel.ts";
import { Icon } from "../Icon.tsx";
import { usePart } from "../useDesk.ts";

const BUSY_TITLE = "You can switch model once this reply is written";

type PickButtonProps = {
  readonly desk: Desk;
  readonly place: Place;
  readonly children?: ReactNode;
};

function Name({ desk, place }: { readonly desk: Desk; readonly place: Place }) {
  const model = usePart(desk, (state) => chosenModel(state.models, state.picked));
  const name = model?.name ?? "Models";
  if (place === "top") {
    return (
      <span className="top__pick-name">
        <span>{name}</span>
        <Icon name="down" />
      </span>
    );
  }
  const tag = model?.isHeld ? "NEURON holders" : "Open to everyone";
  return (
    <>
      <Icon name={model?.isHeld ? "lock" : "layers"} />
      <span className="composer__pick-name" key={name}>
        {name}
      </span>
      <span className="composer__pick-tag">{model ? tag : ""}</span>
      <Icon name="down" />
    </>
  );
}

export function PickButton({ desk, place, children }: PickButtonProps) {
  const isExpanded = usePart(desk, (state) => state.menuFrom === place);
  const isBusy = usePart(desk, (state) => state.conversation.isBusy);
  const hasNoChoice = usePart(desk, (state) => state.isSigning || state.models.length === 0);
  return (
    <button
      className={place === "top" ? "top__pick" : "composer__pick"}
      type="button"
      data-pick
      aria-haspopup="menu"
      aria-expanded={isExpanded}
      aria-controls="models-menu"
      disabled={isBusy || hasNoChoice}
      title={isBusy ? BUSY_TITLE : ""}
      ref={(button) => {
        if (button) desk.pickButtons.set(place, button);
      }}
      onClick={() => toggleModels(desk)}
    >
      <Name desk={desk} place={place} />
      {children}
    </button>
  );
}
