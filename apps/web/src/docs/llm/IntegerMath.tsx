import { Heading } from "../frame/Heading.tsx";
import { INTEGER_MATH, BUILDS } from "./sections.ts";

function IntegerMathSection() {
  return (
    <>
      <Heading section={INTEGER_MATH} />
      <p>
        Solana has no floating point, and two validators must never disagree. Every step uses whole
        numbers, in <code>packages/model/core</code>, a <code>no_std</code> crate compiled into both
        the program and the host tools:
      </p>
      <ul>
        <li>
          <strong>Weights</strong> are int8, with one scale per output column.{" "}
          <strong>Activations</strong> are 16.16 fixed point and are quantized to int8 before each
          matrix multiply.
        </li>
        <li>
          <strong>RMSNorm</strong> uses an integer square root. <strong>Softmax and SiLU</strong>{" "}
          use a fixed-point{" "}
          <code>
            2<sup>x</sup>
          </code>{" "}
          lookup table. <strong>RoPE</strong> reads precomputed tables stored in the model account.
        </li>
        <li>
          <strong>The key/value cache</strong> is int8 with one scale per head vector, stored layer
          by layer in the session account, or for a long session in parts of a few layers each.
        </li>
        <li>
          <strong>Sampling</strong> is greedy, or seeded: softmax at a temperature with a min-p
          cutoff, drawn by a xorshift generator whose seed is stored in the session, so anyone can
          replay a story. A session can also set a repetition penalty: a word used in its last few
          dozen positions scores lower (positive scores divided by the penalty, negative ones
          multiplied, as llama.cpp does), with punctuation left alone. The terminal uses 1.25 over
          64 positions, which keeps SmolLM2 out of loops.
        </li>
      </ul>
      <p>
        The integer path starts out word for word like the float model: the first 114 of the
        reference story&apos;s 255 tokens are identical. Then a small rounding difference changes a
        word, and from there the story goes its own way and stays coherent.{" "}
        <code>npm run model -- compare</code> shows where the two part.
      </p>
    </>
  );
}

function BuildsSection() {
  return (
    <>
      <Heading section={BUILDS} />
      <ul>
        <li>
          <strong>Default (plain bytecode):</strong> matrix multiplies use a packed kernel. Values
          are biased to unsigned so each 64-bit register holds two 32-bit lanes, and one multiply
          instruction does two multiply-adds. This is the build that runs on Solana devnet and
          mainnet.
        </li>
        <li>
          <strong>
            <code>sol-infer</code>:
          </strong>{" "}
          matrix multiplies call <code>sol_infer_matmul_i8</code>, each attention head calls{" "}
          <code>sol_infer_attn_i8</code>, which runs the very same core function (
          <code>attend_head</code>) natively, and a position&apos;s final step (norm, classifier,
          picking the token) calls <code>sol_infer_classify_i8</code>, which runs{" "}
          <code>classify_slices</code> natively. With a 32,000-token vocabulary that step alone is
          more than a transaction in bytecode. A whole layer can also run natively in one call (
          <code>sol_infer_layer_i8</code>, the same <code>layer_slices</code> function), which is
          how a 32-layer model fits a few layers into each transaction. These syscalls only exist on{" "}
          <a href="/docs/rollup.html">Neuron Network</a>.
        </li>
      </ul>
      <p>
        All three kernels (reference, packed, syscall) give bit-identical results; the tests check
        it.
      </p>
    </>
  );
}

export function IntegerMath() {
  return (
    <>
      <IntegerMathSection />
      <BuildsSection />
    </>
  );
}
