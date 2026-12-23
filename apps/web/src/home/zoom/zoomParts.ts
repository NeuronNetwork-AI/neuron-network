export type ZoomParts = {
  readonly section: HTMLElement;
  readonly stage: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly math: HTMLElement;
  readonly hud: HTMLElement;
  readonly pointer: SVGSVGElement;
};

export type Words = {
  readonly steps: readonly HTMLElement[];
  readonly ticks: readonly HTMLElement[];
  readonly hero: HTMLElement | null;
  readonly stepList: HTMLElement | null;
  readonly hint: HTMLElement | null;
};

export function wordsIn(section: HTMLElement): Words {
  const all = (selector: string) => [...section.querySelectorAll<HTMLElement>(selector)];
  return {
    steps: all("[data-level]"),
    ticks: all("[data-zoom-tick]"),
    hero: section.querySelector<HTMLElement>("[data-journey-hero]"),
    stepList: section.querySelector<HTMLElement>("[data-journey-steps]"),
    hint: section.querySelector<HTMLElement>("[data-zoom-hint]"),
  };
}
