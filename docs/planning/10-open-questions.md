# 10 · Open questions and next steps

> [!NOTE]
> Early-stage notes from the project's first days (2026-11-20 to 2026-11-22), kept for history. Many ideas here have since changed or been dropped. The current plan is the [Roadmap](https://neuronnetwork.dev/docs/roadmap/) and [issue #144](https://github.com/NeuronNetwork-AI/neuron-network/issues/144), and what runs today is in the [root README](../../README.md#architecture).

## Decisions still open
- [x] Tagline: "A decentralized network for verifiable, private AI on Solana.", none of the options in [08-naming.md](08-naming.md)
- [ ] Trademark search for "Neuron Network"
- [x] Rollup framework: Anza's `solana-svm`, the engine inside Solana's validator ([apps/chain](../../apps/chain/README.md))
- [x] Models: SmolLM2-360M-Instruct writes the live story, and Qwen3-4B-Instruct-2507 is the model lane's first model. Bigger models come next
- [ ] Treasury: USDC only, or compute-linked / stock basket later (compliance: tokenized stocks restricted in Canada and US)
- [ ] Onramp partner (card to USDC)
- [ ] Three launch verticals and a first partner for each
- [ ] Team plan

## Assumptions to validate with benchmarks
- [x] Actual CU per int8 multiply-add on Solana: ~23 CU naive (apps/chain/README.md); ~4.25 CU with the packed kernel in `packages/model/core` (disassembly, 2026-11-20)
- [x] Txs per token: measured for the v0 model (stories260K, 512 vocab) on the real SVM: 1.91 tx/token in plain bytecode, 0.25 on the rollup with `sol_infer_attn_i8` and `sol_infer_classify_i8` (0.27 before the classifier syscall) (`apps/chain/sequencer/tests/llm.rs`, 2026-11-21). Step transactions don't name a position, so many can land in one block: on mainnet a session is capped by the 12M CU per-account block limit (~5 tokens per block); on the rollup, `npm run model:live` streams ~230–370 tokens/s from a live node with full blocks. Seconds per token on mainnet: to measure
- [ ] Txs per token for an 8M-param model (attention cost now dominates long stories; optimize before scaling)
- [x] Rent cost for weight accounts: measured on mainnet on 2026-12-15, at that day's lower rent: 0.808 SOL for the 313,751-byte v0 model, 0.187 SOL for a 128-token session and 0.396 SOL for the program (see apps/site/docs/llm.html#mainnet-cost; the first estimate was ~2.19 SOL for the model and ~1.0 SOL per 256-token session). CloseSession returns a session's deposit and CloseModel an unfinished upload's (`packages/model/scripts/close.cjs`); a finalized model's deposit stays locked. On devnet since 2026-11-22 and mainnet since 2026-12-15
- [x] Tier 2 tokens/sec with a native CPU matmul syscall: on one laptop's processor, on a local chain, SmolLM2-1.7B writes 5.7 to 6.0 words a second and Qwen3-4B 1.7 to 2.7 ([model-lane.md](../model-lane.md#why-the-step-path-is-slow))

## Next-step menu
- Tier 1 (TinyStories-class model) on a local validator with measured numbers. Done: devnet 2026-11-21, mainnet 2026-12-15
- Spec the Neuron Agent integration against the real code
- Agent wallet + receipt hook on Solana devnet. The allowance is on devnet since 2026-12-07, and receipts run on a local validator
- Spec Tier 2 matmul syscall and rollup config. Done: `sol_infer`, live since 2026-11-23
- Pay-per-verified-task flow (escrow, verification, payout)
- Business dashboard mockup (agents, budgets, receipts, spend)
- Product brief + pitch deck
- Launch narrative and first X thread
