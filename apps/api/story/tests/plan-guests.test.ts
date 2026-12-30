import test from "node:test";
import assert from "node:assert/strict";
import { found } from "../../../../tests/shared/found.ts";
import { planTurn } from "../plan.ts";
import type { PlanParts } from "../plan.ts";
import type { Guest, WelcomeStep } from "../ports.ts";
import type { CastVoice, GuestVoice, Voice } from "../voices.ts";

const voice = <Kind extends Voice>(fields: Partial<Kind>) => fields as Kind;
const friend = (id: string, spokeAt: number) => voice<CastVoice>({ id, name: id.charAt(0).toUpperCase() + id.slice(1), likes: [], spokeAt });
const [lily, ben, max] = [friend("lily", 4), friend("ben", 2), friend("max", 3)];
const character = (wallet: string, name: string) => ({ wallet, name, about: "a shy cat who loves the moon", type: "cat", trait: "shy", love: "the moon", by: "Ann" });
const [MIA, BO] = [character("w1", "Mia"), character("w2", "Bo")];
const voices = new Map([MIA, BO].map((guest) => [guest.wallet, voice<GuestVoice>({ id: "guest", name: guest.name, guest })]));
const readers = ({ step = null, playing = [] }: { step?: WelcomeStep | null; playing?: Guest[] }) => ({ turn: () => step && { step, guest: MIA }, playing: () => playing.map((guest) => ({ guest })) });
const plan = (more: Partial<PlanParts>) =>
  planTurn({
    n: 5, seed: 6, starts: false, chapter: 1, chapterTurn: 1, opening: null, sofar: null, last: lily, cast: [lily, ben, max],
    narrator: voice<Voice>({ id: "narrator", name: "Narrator" }), narration: ["What happens next?"], nextNarration: () => 0, asks: null, guests: null, voiceFor: ({ wallet }) => found(voices.get(wallet)), ...more,
  });

test("a friend welcomes a newcomer, not another reader's character that has waited longer", () => {
  assert.equal(plan({ guests: readers({ step: "answered", playing: [BO] }) }).who, ben);
});

test("a newcomer says hello to a friend, not to another reader's character that just spoke", () => {
  assert.equal(plan({ guests: readers({ step: "speaks", playing: [BO] }), last: found(voices.get(BO.wallet)) }).to, lily);
});

test("nobody is welcomed on a chapter's opening turn", () => {
  const opening = plan({ starts: true, guests: readers({ step: "arrives" }) });
  assert.equal(opening.visit, null);
  assert.equal(opening.guest, undefined);
});

test("every line of a welcome is checked before it is shown", () => {
  for (const step of ["arrives", "speaks", "answered"] as const) assert.equal(plan({ guests: readers({ step }) }).checked, true);
});

test("questions wait for friends, never for a reader's character", () => {
  const asked: string[] = [];
  const asks = { pick: (ids: string[]) => { asked.push(...ids); return null; } };
  plan({ asks, guests: readers({ playing: [BO] }) });
  assert.deepEqual(asked.sort(), ["ben", "max"]);
});

test("a turn's seed is never negative", () => {
  assert.equal(plan({ seed: 3000 }).seed, 3000048595);
});
