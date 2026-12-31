import test from "node:test";
import assert from "node:assert/strict";
import type { DrawJob, StartDrawer } from "../drawer.ts";
import { Pictures } from "../pictures.ts";
import { found } from "../../../../tests/shared/found.ts";

type News = Parameters<StartDrawer>[0];
type Drawing = { whyNot?: string | null; limits?: NonNullable<ConstructorParameters<typeof Pictures>[0]["limits"]>; answer?: (job: DrawJob, news: News) => void };

const MIA = { name: "Mia", about: "a shy cat who loves the moon", who: "Mia", line: "I love the moon!" };
const PNG = Buffer.from("a picture");

function drawing({ whyNot = null, limits = {}, answer = ({ id }, news) => news.onDrawn({ id, png: PNG.toString("base64") }) }: Drawing = {}) {
  const drawers: { ready: boolean; stopped: boolean; news: News }[] = [];
  const jobs: DrawJob[] = [];
  const said: string[] = [];
  const startDrawer: StartDrawer = (news) => {
    const drawer = { ready: true, stopped: false, news };
    drawers.push(drawer);
    return {
      isReady: () => drawer.ready,
      draw: (job) => {
        jobs.push(job);
        answer(job, news);
      },
      stop: () => { drawer.stopped = true; },
    };
  };
  return { pictures: new Pictures({ startDrawer, whyNot, limits, log: (line) => said.push(line) }), drawers, jobs, said };
}
const never = () => {};

test("a picture is drawn once and kept, also when it is asked for twice at once", async () => {
  const { pictures, jobs, drawers } = drawing({ answer: (job, news) => setImmediate(() => news.onDrawn({ id: job.id, png: PNG.toString("base64") })) });
  const [one, same] = await Promise.all([pictures.picture("a", MIA), pictures.picture("a", MIA)]);
  assert.deepEqual([one, same, await pictures.picture("a", MIA)], [PNG, PNG, PNG]);
  assert.deepEqual([jobs.map(({ moment }) => moment), drawers.length], [[MIA], 1]);
});

test("the latest hundred and twenty pictures are kept, and asking for one keeps it longer", async () => {
  const { pictures, jobs } = drawing();
  for (let i = 0; i < 120; i++) await pictures.picture(`${i}`, MIA);
  await pictures.picture("0", MIA);
  await pictures.picture("120", MIA);
  const before = jobs.length;
  await pictures.picture("0", MIA);
  assert.equal(jobs.length, before);
  await pictures.picture("1", MIA);
  assert.equal(jobs.length, before + 1);
});

test("with twenty-four pictures waiting, one more is turned away", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { pictures, jobs } = drawing({ answer: never });
  for (let i = 0; i < 24; i++) void pictures.picture(`${i}`, MIA);
  assert.equal(await pictures.picture("one more", MIA), null);
  assert.equal(jobs.length, 24);
});

test("a picture has eight seconds, then its process is stopped and a new one draws it when it is asked for again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { pictures, drawers, jobs, said } = drawing({ answer: never });
  let answer: Buffer | string | null = "waiting";
  const asked = pictures.picture("a", MIA).then((png) => { answer = png; });
  t.mock.timers.tick(7999);
  await Promise.resolve();
  assert.deepEqual([answer, drawers[0]?.stopped], ["waiting", false]);
  t.mock.timers.tick(1);
  await asked;
  assert.deepEqual([answer, drawers[0]?.stopped, said], [null, true, ["a picture wasn't drawn: it took too long"]]);
  void pictures.picture("a", MIA);
  assert.deepEqual([jobs.length, drawers.length], [2, 2]);
});

test("a picture drawn in time leaves its process running", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { pictures, drawers, said } = drawing();
  assert.deepEqual(await pictures.picture("a", MIA), PNG);
  t.mock.timers.tick(8000);
  assert.deepEqual([drawers[0]?.stopped, said], [false, []]);
});

test("a process that goes away loses only its own pictures, and the next one starts a new process", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { pictures, drawers, jobs, said } = drawing({ answer: never });
  const lost = pictures.picture("a", MIA);
  const [first] = drawers;
  assert.ok(first);
  first.ready = false;
  const kept = pictures.picture("b", MIA);
  first.news.onGone();
  assert.equal(await lost, null);
  const [, second] = drawers;
  const [, job] = jobs;
  assert.ok(second && job);
  second.news.onDrawn({ id: job.id, png: PNG.toString("base64") });
  assert.deepEqual([await kept, drawers.length, said], [PNG, 2, ["a picture wasn't drawn: the drawing process stopped"]]);
});

test("a picture that can't be drawn is said once and isn't kept", async () => {
  const { pictures, jobs, said } = drawing({ answer: ({ id }, { onDrawn }) => onDrawn({ id, error: "no such letter", cannotStart: false }) });
  assert.deepEqual([await pictures.picture("a", MIA), await pictures.picture("a", MIA), pictures.canDraw], [null, null, true]);
  assert.deepEqual([jobs.length, said[0]], [2, "a picture wasn't drawn: no such letter"]);
});

test("a process that can't take or start a picture is an answer of none, and never an error", async () => {
  const { pictures, said } = drawing({ answer: () => { throw new Error("channel closed"); } });
  assert.equal(await pictures.picture("a", MIA), null);
  assert.deepEqual(said, ["a picture wasn't drawn: channel closed"]);
  const unstarted = new Pictures({ startDrawer: () => { throw new Error("no processes left"); }, whyNot: null, log: (line) => said.push(line) });
  assert.deepEqual([await unstarted.picture("a", MIA), await unstarted.picture("a", MIA)], [null, null]);
  assert.deepEqual(said.slice(1), ["a picture wasn't drawn: no processes left", "a picture wasn't drawn: no processes left"]);
});

test("a server that can never draw stops asking, and says why at the start", async () => {
  const broken = drawing({ answer: ({ id }, { onDrawn }) => onDrawn({ id, error: "no fonts", cannotStart: true }) });
  await broken.pictures.tryOne();
  assert.deepEqual([broken.pictures.canDraw, await broken.pictures.picture("a", MIA), broken.jobs.length], [false, null, 1]);
  assert.equal(broken.said.at(-1), "no pictures of readers' characters: no fonts");

  const missing = drawing({ whyNot: "no Satoshi-Bold.ttf" });
  await missing.pictures.tryOne();
  assert.deepEqual([missing.pictures.canDraw, missing.drawers.length, missing.said], [false, 0, ["no pictures of readers' characters: no Satoshi-Bold.ttf"]]);
});

test("one picture drawn at the start proves that they can be", async () => {
  const { pictures, said } = drawing();
  await pictures.tryOne();
  assert.deepEqual([pictures.canDraw, said], [true, ["pictures of readers' characters: ready"]]);
});

test("a server whose first picture fails turns pictures off, and says so", async () => {
  const { pictures, said } = drawing({ answer: ({ id }, { onDrawn }) => onDrawn({ id, error: "no such letter", cannotStart: false }) });
  await pictures.tryOne();
  assert.equal(pictures.canDraw, false);
  assert.equal(said.at(-1), "no pictures of readers' characters: a picture couldn't be drawn");
});

test("a failure that comes after a picture was given up is not said again", async () => {
  const { pictures, drawers, jobs, said } = drawing({ answer: never, limits: { drawMs: 5 } });
  assert.equal(await pictures.picture("a", MIA), null);
  found(drawers[0]).news.onDrawn({ id: found(jobs[0]).id, error: "no such letter", cannotStart: false });
  assert.deepEqual(said, ["a picture wasn't drawn: it took too long"]);
});
