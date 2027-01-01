# The model file

A converted model is one file, `NLM1`: a 64-byte header, then every layer, the final norm, the token embedding, the classifier when the model has one of its own, the RoPE table and the vocabulary. The chain's programs and the model lane's engine read the same file. The code is [`layout.rs`](../packages/model/core/src/layout.rs) and its modules in [`layout/`](../packages/model/core/src/layout).

## Who takes which file

Two sets of rules read the header ([`layout/rules.rs`](../packages/model/core/src/layout/rules.rs)).

- **The chain's rules** (`Rules::Chain`) are what every program and node on a chain accepts. `Config::read`, `Config::validate` and every `Model::parse` without `_for` use them, and they never change for a running chain: a file they refused, they refuse forever, and one they took, they take the same way. So every block replays the same. They allow only the features the chain knows (the query and key norm).
- **The machine's rules** (`Rules::Machine`) are what the model lane's engine and the host tools take: everything the chain takes, and the features only the engine runs (a classifier of its own). `Config::read_for`, `Config::validate_for` and `Model::parse_for` take the rules.

`neuron-llm convert` writes any file the machine's rules take, and says when the chain's programs don't take it. `client-info`, which prepares a model for a chain, reads it under the chain's rules.

## The header

Sizes are checked before anything else reads them, so no offset worked out from them can overflow. A header written before a field existed has 0 there, which reads as what those files were.

## The regions

Every read of a model stays inside one region: the header, each whole layer, the final norm, each block's weights, multipliers and sums (of the embedding, then of the classifier of its own), the RoPE table, the vocabulary offsets and the piece bytes. So a file may be split into parts at any region's start, and a model in parts never reads across two (`regions`).

- A layer's offsets are from the start of the layer.
- The embedding is stored in blocks of columns, a token a column, so a big vocabulary can span several accounts. `emb` is the first block, `emb_stride` the bytes from one block's start to the next, `emb_cols` the columns a block and `n_emb` how many blocks. The last block may be narrower.
- The RoPE table is `seq_len × head_size/2` pairs of (cos, sin) in Q30.
- The vocabulary is `vocab + 1` offsets (u32) into the piece bytes, which follow and run to the end of the file.
- `Layout::new` needs a header the rules took: then none of its sums can overflow.

`Layout::each_unit_region` is `unit_regions` without allocating, because a program's heap is never freed: it calls `f(at, len)` for each region until `f` says stop, and says whether it never did.

## The classifier

The classifier turns the last layer's output into a score for every token. In most small models it is the token embedding itself, read the other way. A model whose `features` has `OWN_CLASSIFIER` (2) stores one of its own ([`layout/output.rs`](../packages/model/core/src/layout/output.rs)): Qwen3-8B and bigger, and most Llamas.

- It sits right after the embedding, in blocks of the same columns, so block `b` of the classifier is block `b` of the embedding moved by `cls - emb.w` bytes. `Layout::cls_block(b)` gives it, and gives the embedding's block for a model without one.
- The first layer of a position reads the embedding (its token's column). The classifier's units read the classifier. Everything else in the file is where it always was, moved along by the classifier's bytes.
- The chain's rules refuse it, so no program on a running chain meets one. The Step path reads it like the engine does, which is how `--check` holds the engine to the Step path on such a model.

When the classifier takes several units, only the last one picks a token, so only it reads the vocabulary (the repetition penalty leaves out tokens that are only punctuation).

The converter stores the classifier of its own when the checkpoint's differs from its embedding. A Hugging Face model with `tie_word_embeddings` false has its `lm_head.weight`; with no `tie_word_embeddings`, a model that stores `lm_head.weight` has its own, and one that doesn't shares the embedding.

## Converting

- The header's `eos` is 0 when the start token ends a text too (llama2.c's models, SmolLM2's base).
- `head_dim` is 0 when the heads split the model's width (every model before Qwen3), so those files didn't change when the field came in.
- The feed-forward's w1 and w3 get zero rows, and w2 zero columns, to a width that is a multiple of 8 (`padded_hidden`). The extra units compute zero, so the model is the same function.
- The RoPE angle is worked out as llama2.c's `run.c` does.

## Parts on a chain

`part_lens_by_unit` cuts a file between units: the header, each layer, the final norm, each block of the embedding or classifier (its weights and both scale tables, which embedding a token needs together), the RoPE table and the vocabulary. A unit runs to the next one's start, padding included. A part that holds one unit may be up to `big_cap` bytes; units only ever join up to `cap`. A small unit joins a part of small units, or a big unit right after it.
