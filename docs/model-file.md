# The model file

A converted model is one file, `NLM1`: a 64-byte header, then every layer, the final norm, the token embedding, the classifier when the model has one of its own, the RoPE table and the vocabulary. The chain's programs and the model lane's engine read the same file. The code is [`layout.rs`](../packages/model/core/src/layout.rs) and its modules in [`layout/`](../packages/model/core/src/layout).

## Who takes which file

Three sets of rules read the header ([`layout/rules.rs`](../packages/model/core/src/layout/rules.rs)).

- **The chain's rules** (`Rules::Chain`) are what every program and node on a chain accepts. `Config::read`, `Config::validate` and every `Model::parse` without `_for` use them, and they never change for a running chain: a file they refused, they refuse forever, and one they took, they take the same way. So every block replays the same. They allow only the features the chain knows (the query and key norm). The programs that run a model step by step, and the models placed at genesis, stay under them on every chain.
- **The rules for bigger models** (`Rules::Bigger`) are what a chain takes for a model added through the model lane from the slot its `[upgrades] bigger_models` names ([docs/model-lane.md](model-lane.md#bigger-models)). Before that slot a chain takes added models under the chain's rules, exactly as it always did. They are the sizes from the file's own header ([Sizes](#sizes)) and the classifier of its own (`OWN_CLASSIFIER`), which Qwen3-8B, 14B and 32B need. They are what the machine's rules were on the day they came in, and they are part of what a block means from that slot on. So they never change either: a later change to the machine's rules is not one to these, and a new feature on a chain needs a set of rules and a slot of its own.
- **The machine's rules** (`Rules::Machine`) are what the model lane's engine, the private machine and the host tools take: everything the chain takes, the features only the engine runs (a classifier of its own), and any size the file's own numbers can hold ([Sizes](#sizes)). `Config::read_for`, `Config::validate_for` and `Model::parse_for` take the rules.

Every file the chain's rules take, the rules for bigger models take too. So a node reads a model that is already on its chain, whichever slot it came in at, under the rules for bigger models: to load it for the engine, to work out the memory and cards it needs, and to check an answer again (`neuron-node check-answer`).

`Model::parse_present` and `Model::parse_present_for` read some of a finalized model's parts, each with where it starts in the whole file. The part holding the header, at 0, has to be there. Reads outside the parts given panic, so check `Model::has` (or `Model::has_unit`) first.

`neuron-llm convert` writes any file the machine's rules take, and says when the chain's programs don't take it. `client-info`, which prepares a model for a chain, reads it under the chain's rules.

## The header

Sizes are checked before anything else reads them, so no offset worked out from them can overflow. A header written before a field existed has 0 there, which reads as what those files were.

## Sizes

The chain's rules cap each size: a model at most 4,096 wide, 16,384 in its feed-forward, 64 layers, 128 heads, queries 8,192 wide, a context of 4,096, a vocabulary of 262,144 in at most 64 blocks. Qwen3-14B and Qwen3-32B are 5,120 wide, so they pass none of them.

The machine's rules, and the rules for bigger models, have no caps of that kind ([`layout/sizes.rs`](../packages/model/core/src/layout/sizes.rs)). They take a header when:

- its parts agree: every count above 0, heads that share out among the key heads, a head even and at most 128 wide (attention keeps a head on the stack), the start and end tokens inside the vocabulary, blocks of columns a multiple of 8;
- every product reads at most `MAX_INPUTS` (131,071) inputs: the width, the queries' width and the feed-forward's. A term is at most 128 · 128 = 2^14, so 131,071 of them stay inside an int32 sum, which is what makes every kernel's sum the same in any order;
- the file and a session of the whole context, worked out with checked sums, come to at most 2^48 bytes. Then no offset `Layout::new`, `SessionLayout::new` or a read works out can overflow.

Whether a machine or a card has room for a model is the engine's to say when it loads it, not the file's.

### How close a wider model comes to the integers' limits

Two limits don't grow with the rules: the residual between layers is a Q16 int32, so a value is at most 32,768, and RMSNorm adds the squares of its inputs into an int64 that stops at its largest value instead of wrapping. Every kernel stops there the same way, so the bytes still agree, but a model that reached it would lose quality. `cargo run --release -p neuron-llm-engine --example headroom -- FILE.nllm [positions]` runs the Step path from the start token, the model writing its own words, and reports both after every layer.

| Model | Width | Sum of squares, below where it stops | Largest value |
|---|---|---|---|
| Qwen3-8B | 4,096 | 336× | 2,288 |
| Qwen3-14B | 5,120 | 12× | 13,085 |
| Qwen3-32B | 5,120 | 7× | 17,186 |

The sums are measured on 12 to 16 positions, after each layer: the input of the next layer's first norm and of the final norm. Nothing saturated. One huge value in a few channels makes up nearly all of a sum, so a wider model doesn't bring it much closer. The residual is the nearer limit: Qwen3-32B's largest value is about half of what it holds.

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
- The chain's rules refuse it, so no program on a running chain meets one. The rules for bigger models take it, for a model added through the lane from their slot, which only the lane's engine runs. The Step path reads it like the engine does, which is how `--check` holds the engine to the Step path on such a model.

When the classifier takes several units, only the last one picks a token, so only it reads the vocabulary (the repetition penalty leaves out tokens that are only punctuation).

The converter stores the classifier of its own when the checkpoint's differs from its embedding. A Hugging Face model with `tie_word_embeddings` false has its `lm_head.weight`; with no `tie_word_embeddings`, a model that stores `lm_head.weight` has its own, and one that doesn't shares the embedding.

## Converting

`neuron-llm convert --hf DIR` reads a Hugging Face folder: `config.json`, and `model.safetensors` or the shards `model.safetensors.index.json` lists ([`host/hf.rs`](../packages/model/core/src/host/hf.rs)). It takes Llama-architecture models such as SmolLM2, and Qwen3. Qwen3 is a Llama with three things more, which the core knows: heads of a width of their own (`head_dim`, 128 whatever the model's width), an RMSNorm over each head's query and key before RoPE with gains of its own, and an epsilon of 1e-6.

- Hugging Face's attention turns the two halves of each head (`rotate_half`). llama2.c, and this crate, turn pairs next to each other. So each head's query and key rows are put in the order llama2.c's `export.py` puts them: row `2i` takes row `i`, and row `2i + 1` takes row `i + head_size/2`. The query and key norms' gains move with the rows they scale. The model computes the same function.
- Weights are bfloat16 (the top half of a float32) or float32. A matrix is `out × in` in the checkpoint and is written `in × out`, each column rounded to int8 against its own largest value: `q[t][j] = round(w[j][t] / amax_j · 127)`, `m[j] = round(amax_j / 127² · 2³²)`, `s[j] = Σ_t q[t][j]`. Norm gains become Q16, the RoPE table Q30.
- `weight_files` lists the weight files in order. The scorecard records each one's SHA-256 as the checkpoint it scored.

### Streamed, a layer at a time

A Hugging Face model converts a layer at a time ([`host/stream.rs`](../packages/model/core/src/host/stream.rs)). The converter reads one layer's tensors, writes that layer's bytes to the file and lets them go, then the final norm, the embedding and the classifier a block of tokens at a time, the RoPE table and the vocabulary. The file is written front to back, with the gaps between regions as zeros, and its SHA-256 is worked out as it goes. After it is written, it is mapped and parsed as any model is.

- The same writer ([`host/write.rs`](../packages/model/core/src/host/write.rs)) turns a checkpoint held whole into bytes, so a model converted either way is the same file. `tests/streamed_convert.rs` holds the two to the same bytes for a Llama, a Qwen3 with a classifier of its own, a stored head that is the embedding, a classifier in several blocks and a balanced model.
- Whether the classifier is the model's own is worked out first, by comparing `lm_head.weight` with the embedding a block at a time.
- A balanced model (one with a file in `packages/model/balance`) is rescaled a layer at a time, as each layer is read ([`host/balance.rs`](../packages/model/core/src/host/balance.rs)): every gain of the layer's two norms is divided by its dimension's power of two, and that dimension's column of the matrices that read the norm (query, key and value; the two feed-forward inputs) is multiplied by it. Both are exact in float, and a layer's rescaling reads nothing outside the layer, so the file is the one the model rescaled whole gives. A balance for another number of layers or another width is refused before anything is written.
- A llama2.c checkpoint converts held whole. Commands other than `convert` load the whole checkpoint, because they run it in float; the ones that read only a converted file or a tokenizer (`lane`, `chat-info`, `encode`, `replay`, `cards`) never load it.

The most memory a conversion took, and how long it took, held whole and streamed, one after the other on the same machine (the streamed one first, so it read the weights from the disk cold). The files are the same bytes.

| Model | Held whole | Streamed |
|---|---|---|
| Qwen3-4B-Instruct-2507 | 21.3 GB, 1 min 30 s | 0.7 GB, 47 s |
| Qwen3-8B | 40.1 GB, 2 min 39 s | 1.2 GB, 1 min 30 s |
| Qwen3-14B | 72.2 GB, 3 min 58 s | 2.0 GB, 2 min 30 s |
| Qwen3-32B | 160.1 GB, 12 min 58 s | 3.0 GB, 5 min 37 s |

- The header's `eos` is 0 when the start token ends a text too (llama2.c's models, SmolLM2's base).
- `head_dim` is 0 when the heads split the model's width (every model before Qwen3), so those files didn't change when the field came in.
- The feed-forward's w1 and w3 get zero rows, and w2 zero columns, to a width that is a multiple of 8 (`padded_hidden`). The extra units compute zero, so the model is the same function.
- The RoPE angle is worked out as llama2.c's `run.c` does.

## Parts on a chain

`part_lens_by_unit` cuts a file between units: the header, each layer, the final norm, each block of the embedding or classifier (its weights and both scale tables, which embedding a token needs together), the RoPE table and the vocabulary. A unit runs to the next one's start, padding included. A part that holds one unit may be up to `big_cap` bytes; units only ever join up to `cap`. A small unit joins a part of small units, or a big unit right after it.
