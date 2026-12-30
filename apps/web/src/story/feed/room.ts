import type { Server } from "../../server/Server.ts";
import type { WalletSession } from "../../wallet/WalletSession.ts";
import { browserFrames } from "../log/browserFrames.ts";
import { Follower } from "../log/Follower.ts";
import { applyEvent, refreshed } from "../state/applyEvent.ts";
import { withEntries } from "../state/log.ts";
import { note } from "../state/logEntries.ts";
import { emptiedStory, INITIAL_STORY } from "../state/storyState.ts";
import type { FeedStatus, StoryState } from "../state/storyState.ts";
import { ValueStore } from "../../state/ValueStore.ts";
import { BarDesk } from "../takePart/BarDesk.ts";
import { barHears } from "../takePart/barHears.ts";
import type { FeedEvent, Hello } from "./events.ts";

const FIRST_BURST_MS = 1500;

export class Room {
  readonly follower = new Follower(browserFrames);
  readonly story: ValueStore<StoryState>;
  readonly bar: BarDesk;
  isUpdating = false;
  #firstAt: number | null = null;

  constructor(server: Server, wallet: WalletSession) {
    this.story = new ValueStore(INITIAL_STORY, (before, after) => {
      if (before.log !== after.log) this.follower.beforeGrowing();
    });
    this.bar = new BarDesk({ server, wallet, cast: () => this.story.state().cast });
  }

  showStatus(status: FeedStatus): void {
    this.story.change({ status });
  }

  empty(): void {
    this.follower.restart();
    this.story.set(emptiedStory(this.story.state()));
  }

  say(text: string): void {
    this.story.set(withEntries(this.story.state(), note(text)));
  }

  refresh(hello: Hello): void {
    this.story.set(refreshed(this.story.state(), hello));
  }

  hear(event: FeedEvent): void {
    const isNew = this.#isNew();
    const before = this.story.state();
    const me = this.bar.state().me?.address ?? null;
    this.story.set(applyEvent(before, event, { me, isNew }));
    if (event.type === "pause" && isNew) this.#showUpdating();
    if (event.type !== "end" || before.turns.has(event.n)) barHears(this.bar, event);
  }

  #showUpdating(): void {
    this.isUpdating = true;
    this.showStatus({ mode: null, label: "Updating" });
  }

  #isNew(): boolean {
    this.#firstAt ??= performance.now();
    return performance.now() - this.#firstAt > FIRST_BURST_MS;
  }
}
