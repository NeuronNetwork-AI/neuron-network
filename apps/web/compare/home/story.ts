import type { Page } from "playwright-core";

const CAST = [
  { id: "lily", name: "Lily", color: "amber" },
  { id: "ben", name: "Ben", color: "cyan" },
  { id: "max", name: "Max", color: "pink" },
];

function turn(n: number, who: string, kind: string, line: string) {
  return [
    { type: "turn", n, who, kind },
    { type: "text", n, text: line },
    { type: "end", n, who, line, slots: [41000 + n, 41003 + n] },
  ];
}

export function storyEvents(takesCharacters: boolean) {
  return {
    backlog: [
      { type: "hello", run: 7, guests: takesCharacters, cast: CAST },
      ...turn(1201, "narrator", "narration", "The wind drops and the garden goes quiet."),
      ...turn(1202, "lily", "speech", "Look, the kite is still up there."),
    ],
    later: [
      ...turn(1203, "max", "speech", "I can climb that tree."),
      { type: "turn", n: 1204, who: "ben", kind: "speech" },
      { type: "text", n: 1204, text: "Wait, let me hold the" },
    ],
  };
}

export function hearStory(takesCharacters: boolean) {
  return async (page: Page): Promise<void> => {
    await page.addInitScript((events) => {
      class Told {
        static readonly CLOSED = 2;
        readonly readyState = 1;
        onopen: (() => void) | null = null;
        onmessage: ((message: { data: string; lastEventId: string }) => void) | null = null;
        constructor() {
          const tell = (list: readonly object[]) =>
            list.forEach((event) =>
              this.onmessage?.({ data: JSON.stringify(event), lastEventId: "" }),
            );
          setTimeout(() => {
            this.onopen?.();
            tell(events.backlog);
            setTimeout(() => tell(events.later), 1_900);
          }, 100);
        }
        close(): void {
          this.onmessage = null;
        }
      }
      Object.defineProperty(window, "EventSource", { value: Told });
    }, storyEvents(takesCharacters));
  };
}

export async function silentStory(page: Page): Promise<void> {
  await page.addInitScript(() => {
    class Silent {
      close(): void {
        document.title = document.title.trim();
      }
    }
    Object.defineProperty(window, "EventSource", { value: Silent });
  });
}
