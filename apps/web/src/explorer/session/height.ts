export type Height = { readonly hold: () => void; readonly release: () => void };

export function createHeight(view: () => HTMLElement | null): Height {
  const floor = (element: HTMLElement) => {
    const top = element.getBoundingClientRect().top + window.scrollY;
    return Math.max(0, Math.round(window.innerHeight - top));
  };
  const keep = (least: (element: HTMLElement) => number) => {
    const element = view();
    if (element) element.style.minHeight = `${least(element)}px`;
  };
  return {
    hold: () => keep((element) => Math.max(element.offsetHeight, floor(element))),
    release: () => keep(floor),
  };
}
