const TALLEST_PX = 200;

export function fit(box: HTMLTextAreaElement): void {
  box.style.height = "auto";
  const edge = box.offsetHeight - box.clientHeight;
  box.style.height = `${Math.min(box.scrollHeight + edge, TALLEST_PX)}px`;
}
