import { BELOW_TABLET } from "../../page/screens.ts";

export const isPhone = () => window.matchMedia(BELOW_TABLET).matches;

export const hasFinePointer = () => window.matchMedia("(pointer: fine)").matches;
