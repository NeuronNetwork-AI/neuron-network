import type { DrawJob, Drawn } from "./drawer.ts";
import { pictureFiles } from "./picture-files.ts";

const IDLE_MS = 10 * 60_000;
const [, , fonts = ""] = process.argv;

const messageOf = (error: unknown): string => (error instanceof Error && error.message ? error.message : "it gave no reason");
const answer = (drawn: Drawn): void => void process.send?.(drawn);
const stop = (): never => process.exit(0);

const painter = import("./picture.ts").then(({ openPainter }) => openPainter(pictureFiles(fonts)));
painter.catch(() => {});
let idle = setTimeout(stop, IDLE_MS);

async function drawOne({ id, moment }: DrawJob): Promise<void> {
  clearTimeout(idle);
  const draw = await painter.catch((error: unknown) => {
    process.send?.({ id, error: messageOf(error), cannotStart: true } satisfies Drawn, stop);
  });
  if (!draw) return;
  try {
    answer({ id, png: draw(moment).toString("base64") });
  } catch (error) {
    answer({ id, error: messageOf(error), cannotStart: false });
  }
  clearTimeout(idle);
  idle = setTimeout(stop, IDLE_MS);
}

process.on("message", (job) => void drawOne(job as DrawJob));
process.on("disconnect", stop);
