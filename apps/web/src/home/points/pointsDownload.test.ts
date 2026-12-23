import { describe, expect, it, vi } from "vite-plus/test";
import { createPointsDownload } from "./pointsDownload.ts";
import type { Points } from "./pointsDownload.ts";

const POINTS = 3000;

function neuron(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(8 + POINTS * 12);
  bytes.set([0x4e, 0x52, 0x4e, 0x32, POINTS & 255, POINTS >> 8, 0, 0]);
  return bytes;
}

function loading(...answers: readonly (() => Response)[]) {
  const asked: (string | undefined)[] = [];
  const load = async (_url: URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    asked.push(headers.get("Range") ?? undefined);
    const answer = answers[Math.min(asked.length, answers.length) - 1];
    if (!answer) throw new Error("no answer");
    return answer();
  };
  return { asked, load };
}

async function finished(load: typeof fetch | ReturnType<typeof loading>["load"], isSmall = false) {
  vi.useFakeTimers();
  const download = createPointsDownload({ load, isSmall });
  const seen: Points[] = [];
  download.follow((points) => seen.push(points));
  download.start();
  await vi.advanceTimersByTimeAsync(10_000);
  return seen.at(-1);
}

describe("downloading the points", () => {
  it("asks for the rest after a download is cut off", async () => {
    const whole = neuron();
    const { asked, load } = loading(
      () => new Response(whole.slice(0, 8 + 12 * 100), { status: 200 }),
      () => new Response(whole.slice(8 + 12 * 100), { status: 206 }),
    );

    const points = await finished(load);

    expect(asked).toEqual([undefined, "bytes=1208-"]);
    expect([points?.got, points?.ended, points?.failed]).toEqual([3000, true, false]);
  });

  it("asks a small screen's half only", async () => {
    const { asked, load } = loading(() => new Response(neuron(), { status: 206 }));

    await finished(load, true);

    expect(asked[0]).toBe("bytes=0-438751");
  });

  it("gives up after three tries and says it failed", async () => {
    const { asked, load } = loading(() => new Response("", { status: 404 }));

    const points = await finished(load);

    expect(asked).toHaveLength(3);
    expect([points?.got, points?.failed]).toEqual([0, true]);
  });
});
