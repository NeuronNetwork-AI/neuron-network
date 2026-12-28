import { BELOW_LAPTOP } from "../../page/screens.ts";

export const CLOSE_MENU_ON_NARROW = `if (matchMedia("${BELOW_LAPTOP}").matches) {
  document.currentScript.previousElementSibling.removeAttribute("open");
}`;
