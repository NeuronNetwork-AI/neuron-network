import { vi } from "vite-plus/test";

const ONLY_THE_MIDDLE = "-50%";
const watching = new Set<FakeObserver>();

class FakeObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin: string;
  readonly scrollMargin = "";
  readonly thresholds = [];
  readonly #tell: IntersectionObserverCallback;
  readonly #seen = new Map<Element, boolean>();

  constructor(
    tell: IntersectionObserverCallback,
    { rootMargin = "" }: IntersectionObserverInit = {},
  ) {
    this.#tell = tell;
    this.rootMargin = rootMargin;
    watching.add(this);
  }
  observe(element: Element) {
    this.#seen.set(element, false);
  }
  unobserve(element: Element) {
    this.#seen.delete(element);
  }
  disconnect() {
    this.#seen.clear();
    watching.delete(this);
  }
  takeRecords() {
    return [];
  }
  moveTo(middle: Element) {
    this.#seen.forEach((wasSeen, target) => {
      const isIntersecting = target === middle || (this.#seesAbove() && isAfter(middle, target));
      if (isIntersecting === wasSeen) return;
      this.#seen.set(target, isIntersecting);
      this.#tell([{ isIntersecting, target } as IntersectionObserverEntry], this);
    });
  }
  #seesAbove() {
    return !this.rootMargin.startsWith(ONLY_THE_MIDDLE);
  }
}

function isAfter(element: Element, other: Element): boolean {
  const { DOCUMENT_POSITION_FOLLOWING } = Node;
  return Boolean(other.compareDocumentPosition(element) & DOCUMENT_POSITION_FOLLOWING);
}

function reach(element: Element | null | undefined): void {
  if (!element) throw new Error("there is no such element to scroll to");
  watching.forEach((observer) => observer.moveTo(element));
}

export function fakeSight() {
  watching.clear();
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  return { reach };
}
