import type { Desk } from "../../desk/Desk.ts";
import { toggleMenu } from "../../desk/drawer.ts";
import { useMenuShown } from "./useMenuShown.ts";

export function MenuToggle({ desk }: { readonly desk: Desk }) {
  const isShown = useMenuShown(desk);
  return (
    <button
      className="menu-toggle"
      type="button"
      aria-controls="side"
      aria-expanded={isShown}
      aria-label={isShown ? "Hide the menu" : "Show the menu"}
      ref={desk.holdMenuButton}
      onClick={() => toggleMenu(desk)}
    >
      <span aria-hidden="true" />
    </button>
  );
}
