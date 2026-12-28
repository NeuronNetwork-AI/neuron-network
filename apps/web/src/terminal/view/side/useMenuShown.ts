import { BELOW_TABLET } from "../../../page/screens.ts";
import { useMatches } from "../../../page/useMatches.ts";
import type { Desk } from "../../desk/Desk.ts";
import { usePart } from "../useDesk.ts";

export function useMenuShown(desk: Desk): boolean {
  const isPhone = useMatches(BELOW_TABLET);
  const isDrawerOpen = usePart(desk, (state) => state.isDrawerOpen);
  const isMenuHidden = usePart(desk, (state) => state.isMenuHidden);
  return isPhone ? isDrawerOpen : !isMenuHidden;
}
