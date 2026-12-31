import { vi } from "vite-plus/test";

export function boxesAreWide(content: number, box: number): void {
  vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(content);
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(box);
  vi.spyOn(window, "getComputedStyle").mockReturnValue(
    Object.assign(document.createElement("div").style, { overflowX: "auto" }),
  );
}
