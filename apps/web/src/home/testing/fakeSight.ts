import { vi } from "vite-plus/test";

type Tell = IntersectionObserverCallback;

const watched = new Map<Element, Tell>();

class FakeObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "";
  readonly scrollMargin = "";
  readonly thresholds = [];
  readonly #tell: Tell;

  constructor(tell: Tell) {
    this.#tell = tell;
  }
  observe(element: Element) {
    watched.set(element, this.#tell);
  }
  unobserve(element: Element) {
    watched.delete(element);
  }
  disconnect() {
    watched.forEach((tell, element) => {
      if (tell === this.#tell) watched.delete(element);
    });
  }
  takeRecords() {
    return [];
  }
}

function reach(element: Element | null | undefined): void {
  const tell = element && watched.get(element);
  if (!tell) throw new Error("nothing watches this element");
  const seen = { isIntersecting: true, target: element };
  tell([seen as IntersectionObserverEntry], new FakeObserver(tell));
}

export function fakeSight() {
  watched.clear();
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  return { reach };
}
