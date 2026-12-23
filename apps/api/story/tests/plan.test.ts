import test from "node:test";
import assert from "node:assert/strict";
import type { WaitingAsk } from "../asks/line.ts";
import { planTurn } from "../plan.ts";
import type { Plan, PlanParts } from "../plan.ts";
import type { Guest, Welcome, WelcomeStep } from "../ports.ts";
import type { CastVoice, GuestVoice, Voice } from "../voices.ts";

const voice = <Kind extends Voice>(fields: Partial<Kind>) => fields as Kind;
const friend = (id: string, spokeAt: number) => voice<CastVoice>({ id, name: id.charAt(0).toUpperCase() + id.slice(1), likes: [], spokeAt });
const [lily, ben, max] = [friend("lily", 4), friend("ben", 2), friend("max", 3)];
const narrator = voice<Voice>({ id: "narrator", name: "Narrator" });
const MIA = { wallet: "w1", name: "Mia", about: "a shy cat who loves the moon", type: "cat", trait: "shy", love: "the moon", by: "Ann" };
const mia = voice<GuestVoice>({ id: "guest", name: "Mia", guest: MIA });
const story = ({ visit = null, playing = [] }: { visit?: Welcome | null; playing?: Guest[] } = {}) => ({ turn: () => visit, playing: () => playing.map((guest) => ({ guest })) });
const waiting = (to: string) => ({ pick: (ids: string[]) => (ids.includes(to) ? ({ id: "q", wallet: "w2", to, text: "Why?" } as WaitingAsk) : null) });
const plan = (more: Partial<PlanParts> = {}) => planTurn({ n: 5, seed: 6, starts: false, chapter: 1, chapterTurn: 1, opening: null, sofar: null, last: lily, cast: [lily, ben, max], narrator, narration: ["What happens next?", "Then what?"], nextNarration: () => 1, asks: null, guests: null, voiceFor: () => mia, ...more });
const short = ({ who, to, question }: Plan) => [who.name, to.name, question];

test("whoever has waited longest speaks, to whoever spoke last", () => {
  assert.deepEqual(short(plan()), ["Ben", "Lily", "What does Ben say to Lily?"]);
  assert.equal(plan({ last: ben }).who, max);
});

test("the narrator's own turn asks the next of its questions", () => {
  const p = plan({ chapterTurn: 3 });
  assert.deepEqual([p.who, p.kind, p.question], [narrator, "narration", "Then what?"]);
});

test("a reader's question goes before the longest wait, but never to who just spoke or on an opening turn", () => {
  const p = plan({ asks: waiting("max") });
  assert.deepEqual([p.who, p.ask, p.checked], [max, { id: "q", by: "w2", text: "Why?" }, true]);
  assert.equal(plan({ asks: waiting("lily") }).asked, null);
  assert.equal(plan({ asks: waiting("narrator"), starts: true }).asked, null);
  assert.equal(plan({ asks: waiting("narrator"), chapterTurn: 3 }).who, narrator);
});

test("a reader's character is brought in, speaks, and is welcomed by a friend, before any question", () => {
  const at = (step: WelcomeStep) => plan({ asks: waiting("max"), guests: story({ visit: { step, guest: MIA } }) });
  assert.deepEqual([at("arrives").who, at("arrives").question.slice(0, 27)], [narrator, "A new friend comes to play:"]);
  assert.deepEqual(short(at("speaks")), ["Mia", "Lily", "Mia says hello to Lily. What does Mia say about the moon?"]);
  assert.deepEqual(short(at("answered")), ["Ben", "Mia", "What does Ben say to welcome Mia?"]);
  assert.deepEqual(at("speaks").guest, { name: "Mia", about: MIA.about, step: "speaks", wallet: "w1", by: "Ann" });
  assert.equal(at("speaks").asked, null);
});

test("a reader's character that stayed takes turns like a friend, and is spoken to", () => {
  const p = plan({ guests: story({ playing: [MIA] }) });
  assert.deepEqual([...short(p), p.name, p.guest?.step], ["Mia", "Lily", "What does Mia the cat say to Lily?", "Mia", "in"]);
  assert.deepEqual(short(plan({ last: mia, guests: story({ playing: [MIA] }) })), ["Ben", "Mia", "What does Ben say to Mia?"]);
  assert.equal(p.checked, true);
  assert.equal(plan().checked, false);
});

test("a turn's seed is the same each time that turn is planned", () => {
  assert.deepEqual([plan().seed, plan({ n: 6 }).seed], [6 * 1000003 + 5 * 7919, 6 * 1000003 + 6 * 7919]);
});
