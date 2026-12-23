import type { Drawer, Drawn, StartDrawer } from "./drawer.ts";
import type { Moment } from "./moment.ts";

const LIMITS = { kept: 120, queued: 24, drawMs: 8000 };
const TRIAL_KEY = "trial";
const TRIAL: Moment = { name: "Mia", about: "a shy cat who loves the moon", who: "Mia", line: "I love the moon!" };

type Job = { drawer: Drawer; finish: (png: Buffer | null) => void; timer: NodeJS.Timeout };
type PicturesParts = { startDrawer: StartDrawer; whyNot: string | null; limits?: Partial<typeof LIMITS>; log: (line: string) => void };

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class Pictures {
  readonly #startDrawer: StartDrawer;
  readonly #limits: typeof LIMITS;
  readonly #log: (line: string) => void;
  readonly #drawn = new Map<string, Buffer>();
  readonly #beingDrawn = new Map<string, Promise<Buffer | null>>();
  readonly #jobs = new Map<number, Job>();
  #drawer: Drawer | null = null;
  #lastId = 0;
  #whyNot: string | null;

  constructor({ startDrawer, whyNot, limits, log }: PicturesParts) {
    this.#startDrawer = startDrawer;
    this.#whyNot = whyNot;
    this.#limits = { ...LIMITS, ...limits };
    this.#log = log;
  }

  get canDraw(): boolean {
    return this.#whyNot === null;
  }

  async picture(key: string, moment: Moment): Promise<Buffer | null> {
    const drawn = this.#drawn.get(key);
    if (drawn) {
      this.#keep(key, drawn);
      return drawn;
    }
    if (!this.canDraw) return null;
    const underWay = this.#beingDrawn.get(key);
    if (underWay) return underWay;
    if (this.#jobs.size >= this.#limits.queued) return null;
    const drawing = this.#draw(moment);
    this.#beingDrawn.set(key, drawing);
    const png = await drawing;
    this.#beingDrawn.delete(key);
    if (png) this.#keep(key, png);
    return png;
  }

  async tryOne(): Promise<void> {
    if (this.canDraw) {
      const png = await this.picture(TRIAL_KEY, TRIAL);
      this.#drawn.delete(TRIAL_KEY);
      if (!png) this.#whyNot ??= "a picture couldn't be drawn";
    }
    this.#log(this.canDraw ? "pictures of readers' characters: ready" : `no pictures of readers' characters: ${this.#whyNot}`);
  }

  #keep(key: string, png: Buffer): void {
    this.#drawn.delete(key);
    this.#drawn.set(key, png);
    const [oldest] = this.#drawn.keys();
    if (oldest !== undefined && this.#drawn.size > this.#limits.kept) this.#drawn.delete(oldest);
  }

  #draw(moment: Moment): Promise<Buffer | null> {
    this.#lastId += 1;
    const id = this.#lastId;
    return new Promise((finish) => {
      try {
        const drawer = this.#readyDrawer();
        this.#jobs.set(id, { drawer, finish, timer: setTimeout(() => this.#giveUp(id, drawer), this.#limits.drawMs) });
        drawer.draw({ id, moment });
      } catch (error) {
        this.#log(`a picture wasn't drawn: ${messageOf(error)}`);
        this.#finish(id, null);
        finish(null);
      }
    });
  }

  #giveUp(id: number, drawer: Drawer): void {
    drawer.stop();
    if (this.#drawer === drawer) this.#drawer = null;
    this.#fail(id, "it took too long");
  }

  #readyDrawer(): Drawer {
    if (this.#drawer?.isReady()) return this.#drawer;
    const started = this.#startDrawer({ onDrawn: (drawn) => this.#take(drawn), onGone: () => this.#lose(started) });
    this.#drawer = started;
    return started;
  }

  #take(drawn: Drawn): void {
    if ("png" in drawn) return this.#finish(drawn.id, Buffer.from(drawn.png, "base64"));
    if (drawn.cannotStart) this.#whyNot = drawn.error;
    return this.#fail(drawn.id, drawn.error);
  }

  #lose(drawer: Drawer): void {
    for (const [id, job] of this.#jobs) if (job.drawer === drawer) this.#fail(id, "the drawing process stopped");
  }

  #fail(id: number, why: string): void {
    if (this.#jobs.has(id)) this.#log(`a picture wasn't drawn: ${why}`);
    this.#finish(id, null);
  }

  #finish(id: number, png: Buffer | null): void {
    const job = this.#jobs.get(id);
    if (!job) return;
    this.#jobs.delete(id);
    clearTimeout(job.timer);
    job.finish(png);
  }
}
