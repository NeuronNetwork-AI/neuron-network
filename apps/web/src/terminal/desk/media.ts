export const isPhone = () => window.matchMedia("(max-width: 760px)").matches;

export const hasFinePointer = () => window.matchMedia("(pointer: fine)").matches;
