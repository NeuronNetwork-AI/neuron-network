import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { drawerWith } from "../drawer.ts";
import type { DrawJob, Drawn } from "../drawer.ts";
import { whyNoPictures } from "../picture-files.ts";

const FONTS = process.env.NEURON_FONTS || path.join(import.meta.dirname, "../../../../packages/model/weights/fonts");
const MIA = { name: "Mia", about: "a shy cat who loves the moon", who: "Mia", line: "I love the moon!" };

function started(t: TestContext, fonts: string) {
  const news = { drawn: (_drawn: Drawn) => {}, gone: () => {} };
  const drawer = drawerWith(fonts)({ onDrawn: (drawn) => news.drawn(drawn), onGone: () => news.gone() });
  t.after(() => drawer.stop());
  const alive = setInterval(() => {}, 1000);
  t.after(() => clearInterval(alive));
  const gone = new Promise<void>((resolve) => { news.gone = resolve; });
  const draw = (job: DrawJob) => new Promise<Drawn>((resolve) => {
    news.drawn = resolve;
    drawer.draw(job);
  });
  return { drawer, gone, draw };
}

test("a second process draws a picture as a PNG of 1200 by 630, and ends when it is stopped", async (t) => {
  if (!fs.existsSync(path.join(FONTS, "Satoshi-Bold.ttf"))) return t.skip("the site's typeface isn't here: NEURON_FETCH_FONTS=1 sh packages/model/scripts/fetch.sh");
  const { drawer, gone, draw } = started(t, FONTS);
  for (const [id, moment] of [[1, MIA], [2, { ...MIA, who: null, line: "Mia came to play. ".repeat(40) }]] as const) {
    const drawn = await draw({ id, moment });
    assert.ok("png" in drawn);
    const png = Buffer.from(drawn.png, "base64");
    assert.deepEqual([drawn.id, png.subarray(1, 4).toString(), png.readUInt32BE(16), png.readUInt32BE(20)], [id, "PNG", 1200, 630]);
  }
  assert.equal(drawer.isReady(), true);
  drawer.stop();
  await gone;
  return assert.equal(drawer.isReady(), false);
});

test("a second process that can't start says so and ends by itself", async (t) => {
  const { gone, draw } = started(t, "/no-fonts");
  assert.deepEqual(await draw({ id: 7, moment: MIA }), { id: 7, error: "no bold file: /no-fonts/Satoshi-Bold.ttf", cannotStart: true });
  await gone;
});

test("a missing typeface is named before anything is drawn", () => {
  assert.match(whyNoPictures("/no-fonts") ?? "", /^no .*no-fonts\/Satoshi-Bold\.ttf$/);
});
