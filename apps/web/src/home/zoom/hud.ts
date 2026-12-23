const SWAP_MS = 180;

export function createHud(element: HTMLElement, stop: AbortSignal) {
  let wanted = "";
  let lastStep: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  stop.addEventListener("abort", () => clearTimeout(timer));
  return (text: string, step: number): void => {
    if (text === wanted) return;
    wanted = text;
    clearTimeout(timer);
    if (step !== lastStep) {
      element.classList.add("is-swapping");
      timer = setTimeout(() => {
        element.textContent = wanted;
        element.classList.remove("is-swapping");
      }, SWAP_MS);
    } else element.textContent = text;
    lastStep = step;
  };
}
