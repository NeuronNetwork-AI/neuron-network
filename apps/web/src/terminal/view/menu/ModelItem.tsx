import { useWallet } from "../../../wallet/useWallet.ts";
import type { Desk } from "../../desk/Desk.ts";
import { aboutOf } from "../../models/rule.ts";
import type { Model } from "../../models/model.ts";
import { chooseFromMenu } from "../../models/pickModel.ts";
import { Icon } from "../Icon.tsx";
import { usePart } from "../useDesk.ts";

type ItemProps = {
  readonly desk: Desk;
  readonly model: Model;
};

function Tag({ isHeld }: { readonly isHeld: boolean }) {
  if (!isHeld) return <span className="tag tag--open">Open to everyone</span>;
  return (
    <span className="tag tag--held">
      <Icon name="lock" />
      NEURON holders
    </span>
  );
}

function Mark({ desk, model, isOn }: ItemProps & { readonly isOn: boolean }) {
  const hasPass = usePart(desk, (state) => state.pass !== null);
  const isConnected = useWallet().kind === "connected";
  const asks = !isOn && model.isHeld && !hasPass;
  return (
    <span className="menu__right">
      {isOn && <Icon name="check" />}
      {asks && <span className="menu__connect">{isConnected ? "Sign in" : "Connect wallet"}</span>}
    </span>
  );
}

export function ModelItem({ desk, model }: ItemProps) {
  const isOn = usePart(desk, (state) => state.picked === model.id);
  const openedAt = usePart(desk, (state) => state.menuAt);
  return (
    <button
      className="menu__model"
      type="button"
      tabIndex={-1}
      role="menuitemradio"
      aria-checked={isOn}
      onClick={() => chooseFromMenu(desk, model)}
    >
      <span className="menu__name">
        <span>{model.name}</span>
        <Tag isHeld={model.isHeld} />
      </span>
      <Mark desk={desk} model={model} isOn={isOn} />
      <span className="menu__about">{aboutOf(model, openedAt)}</span>
    </button>
  );
}
