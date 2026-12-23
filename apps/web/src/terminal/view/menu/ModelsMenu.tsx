import { useEffect } from "react";
import type { Desk } from "../../desk/Desk.ts";
import { closeModels } from "../../desk/menu.ts";
import { usePart } from "../useDesk.ts";
import { ModelItem } from "./ModelItem.tsx";
import { menuMove } from "./menuMove.ts";
import { usePlacedMenu } from "./usePlacedMenu.ts";

function pressed(desk: Desk, menu: HTMLElement, event: KeyboardEvent): void {
  if (event.key === "Tab") return closeModels(desk, false);
  const items = [...menu.querySelectorAll<HTMLButtonElement>(".menu__model")];
  const move = menuMove(
    event.key,
    items.findIndex((item) => item === document.activeElement),
    items.length,
  );
  if (move === null) return;
  event.preventDefault();
  if (move === "close") return closeModels(desk, true);
  items[move]?.focus();
}

export function ModelsMenu({ desk }: { readonly desk: Desk }) {
  const from = usePart(desk, (state) => state.menuFrom);
  const models = usePart(desk, (state) => state.models);
  const menu = usePlacedMenu(desk, from);
  useEffect(() => {
    const element = menu.current;
    if (!element) return undefined;
    const press = (event: KeyboardEvent) => pressed(desk, element, event);
    element.addEventListener("keydown", press);
    return () => element.removeEventListener("keydown", press);
  }, [desk, menu]);
  return (
    <div
      className="menu menu--models"
      data-models-menu
      id="models-menu"
      role="menu"
      aria-label="Models"
      hidden={!from}
      ref={menu}
    >
      {from && (
        <>
          <p className="menu__label">Models on Neuron Network</p>
          {models.map((model) => (
            <ModelItem key={model.id} desk={desk} model={model} />
          ))}
          <div className="menu__rule" />
          <p className="menu__foot">Switching starts a new conversation.</p>
        </>
      )}
    </div>
  );
}
