export const NARROW_SCREEN = "(max-width: 959px)";

export const CLOSE_MENU_ON_NARROW = `if (matchMedia("${NARROW_SCREEN}").matches) {
  document.currentScript.previousElementSibling.removeAttribute("open");
}`;
