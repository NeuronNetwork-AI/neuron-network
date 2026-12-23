// The Step planner against the program's own rule (apps/chain/programs/neuron_llm, MeteredBudget):
// a unit after the first runs only with a quarter more compute left than the dearest unit so
// far took, its own work included. A plan that asks for more units than that rule lets run
// makes every Step land short of the plan, and a turn that keeps replanning gives up. That
// happened to Qwen3-1.7B past position 1,137 when the plan left out the program's own work.
import test from "node:test";
import assert from "node:assert";
import { ChatModel, StorySession } from "../session.ts";
import type { ModelFile } from "../session.ts";
import type { PublicKey } from "@solana/web3.js";
import { found } from "../../../tests/shared/found.ts";

type Shape = Pick<ModelFile, "dim" | "hidden" | "n_heads" | "n_kv_heads" | "n_layers" | "head_size" | "q_dim" | "wide_layers" | "logits_in_session" | "classifier_unit_cols"> & { vocab: number };

const STEP_CU = 3_000_000;
// The program's own work, from the dearest measured on a local chain (2026-12-15): about 3,000
// a Step, and at most 66,000 a unit (the last piece of Qwen3-1.7B's classifier, which picks
// and logs the token; a layer is 47,000).
const STEP_WORK = 3_000;
const UNIT_WORK = 66_000;

// The two shapes on a chain with big models. Every part is a byte, so only compute bounds a
// Step here.
const SHAPES = {
  "SmolLM2-1.7B": { dim: 2048, hidden: 8192, n_heads: 32, n_kv_heads: 32, n_layers: 24, vocab: 49_152 },
  "Qwen3-1.7B": { dim: 2048, hidden: 6144, n_heads: 16, n_kv_heads: 8, n_layers: 28, vocab: 151_936, head_size: 128, q_dim: 2048, wide_layers: true, logits_in_session: true, classifier_unit_cols: [50_960, 50_960, 50_016] },
  "Qwen3-4B": { dim: 2560, hidden: 9728, n_heads: 32, n_kv_heads: 8, n_layers: 36, vocab: 151_936, head_size: 128, q_dim: 4096, wide_layers: true, logits_in_session: true, classifier_unit_cols: [40_800, 40_800, 40_800, 29_536] },
} satisfies Record<string, Shape>;

function model(shape: Shape): ChatModel {
  const nL = shape.n_layers;
  const layerParts = [...Array(nL)].map((_, l) => [1 + l]);
  const embParts = [nL + 1, nL + 2];
  const info = {
    ...shape,
    big_models: true,
    seq_len: 2048,
    part_layers: 2,
    kv_parts: [...Array(nL / 2)].map(() => 1),
    head_len: 1,
    parts: [1, ...layerParts.flat().map(() => 1), ...embParts.map(() => 1)],
    in_place_parts: [],
    layer_parts: layerParts,
    emb_parts: embParts,
    emb_cols: Math.ceil(shape.vocab / embParts.length),
    classifier_parts: embParts,
    classifier_unit_parts: shape.logits_in_session ? found(shape.classifier_unit_cols).map(() => embParts) : undefined,
    vocab: [...Array(shape.vocab)].map(() => []),
  };
  return new ChatModel(info as unknown as ModelFile, null as unknown as PublicKey, null as unknown as PublicKey, []);
}

/** Plans a whole context of 2,048 positions, every one written by the model or every one a
 *  prompt's, and runs each Step's units through the program's rule. */
function check(m: ChatModel, writing: boolean): Map<number, number> {
  const nL = m.info.n_layers;
  const story = Object.create(StorySession.prototype);
  story.model = m;
  const st = { nPrompt: writing ? 1 : 2048, tokens: [0], maxSeq: 2048, stopAt: 0 };
  const at = { pos: 0, layer: 0, end: false };
  const per = new Map<number, number>();
  while (!at.end && at.pos < 2047) {
    let [pos, layer] = [at.pos, at.layer];
    const t = story.planStep(at, st);
    assert.ok(t, `a Step at position ${pos}`);
    let left = STEP_CU - STEP_WORK;
    let dearest = 0;
    for (let u = 0; u < t.units; u++) {
      const generating = layer >= nL && pos + 1 >= st.nPrompt;
      assert.ok(u === 0 || left >= dearest + dearest / 4, `position ${pos}, layer ${layer}: the program stops before unit ${u + 1} of ${t.units}`);
      const took = m.unitCu(pos, layer, generating) + UNIT_WORK;
      left -= took;
      dearest = Math.max(dearest, took);
      assert.ok(left >= 0, `position ${pos}, layer ${layer}: the Step runs out of compute`);
      if (layer < nL || (generating && layer + 1 < nL + m.classifierUnits)) layer += 1;
      else [pos, layer] = [pos + 1, 0];
    }
    per.set(t.units, (per.get(t.units) || 0) + 1);
  }
  return per;
}

/** Checks every position, and returns the most units a Step of the model's own writing got:
 *  the plan isn't safe by doing nothing. */
function plansFit(shape: Shape): number {
  const m = model(shape);
  check(m, false);
  return Math.max(...check(m, true).keys());
}

test("SmolLM2-1.7B: the program runs every unit the plan asks for, at every position", () => {
  assert.strictEqual(plansFit(SHAPES["SmolLM2-1.7B"]), 2);
});

test("Qwen3-1.7B: the program runs every unit the plan asks for, at every position", () => {
  assert.strictEqual(plansFit(SHAPES["Qwen3-1.7B"]), 3);
});

test("Qwen3-4B: the program runs every unit the plan asks for, at every position", () => {
  // A layer is over 1.6M compute units, more than half a Step: one to a Step.
  assert.strictEqual(plansFit(SHAPES["Qwen3-4B"]), 1);
});
