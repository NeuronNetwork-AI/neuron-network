# The model lane's engine

The engine lets Neuron Network serve open models at speed while every answer stays checkable. It writes a model's whole reply in one call, for many conversations at once, on the processor or on graphics cards, and leaves the same bytes as the program on chain.

A node runs the [model lane](../../../docs/model-lane.md) with it ([`apps/chain/node/src/lane`](../../../apps/chain/node/src/lane/README.md)). On chain, the program works through a reply one step at a time (the Step path). The engine reads a whole question in one pass and shares each pass between conversations, which is what makes it faster.

## Must not

Leave a single byte different from the Step path, whatever it runs on. That is why a card, a split or a batch can be chosen freely, and why anyone can check an answer.

It holds because the int8 products are the one part shared out. Every term is at most 2^14 in size and a row has at most 131,071 of them, so no sum can pass what an int32 holds. Whole numbers that can't overflow add up to the same total in any order. The kernels for the card ([`src/gpu`](src/gpu) for Metal and Vulkan, [`src/gpu/cuda`](src/gpu/cuda) for CUDA) use whole numbers and round where the core rounds.

[`src/check.rs`](src/check.rs) proves it, by running the same conversations both ways and comparing every byte. `npm run model:test` runs that on the small models. After changing the engine, or for a new model, run it at that model's size:

```bash
cargo build --release --manifest-path packages/model/Cargo.toml -p neuron-llm                     # --features gpu for cards, cuda for CUDA
packages/model/target/release/neuron-llm lane --blob qwen3-4b-instruct-2507.nllm --check          # --gpu, or --cards all
packages/model/target/release/neuron-llm lane --blob qwen3-4b-instruct-2507.nllm --bench          # speeds
npm run model:lane-check                                                                          # --check on every converted model
```

## Speed

Qwen3-4B on a laptop with an M4 Pro and 24 GB of memory. `--bench` measures any model again.

| | Read a question of 1,827 tokens | One reply | 16 replies at once |
|---|---|---|---|
| Processor | 18.5–21.0 s | 17–20 tokens/s | 88–96 tokens/s |
| The laptop's own graphics | 15.6–16.2 s | 22.4–22.6 tokens/s | 87.4–87.5 tokens/s |

On the local chain the Step path takes 760 seconds for that question and 12 words. A small model writes more slowly on this card than on the processor, because every word is a trip to the card.

A run can be cut short: `Engine::run_while` asks before each word whether to go on, which is how a stopped answer frees the machine.

## Checking an answer in one pass

Writing goes a word at a time, but a finished answer can go through the model in one pass, like a question. At each word, the model's pick has to be the word in the text. When something differs, the check names the first place and what the model does there ([`src/reread.rs`](src/reread.rs)).

- `Engine::reread` takes any number of conversations, on the processor or on cards.
- `reread_by_layer` needs no loaded model. It holds one layer's weights at a time, so a 200-word answer from Qwen3-4B takes 2.1–2.6 seconds and 0.55 GB of memory on the laptop, against 10.5 seconds to write it.
- Checking 16 answers at once saves little, because they already share their passes when they are written.

`neuron-node check-answer` uses it for [one answer of a chain](../../../apps/chain/README.md#checking-one-answer), and a node uses it for [answers written on other machines](../../../apps/chain/README.md#answers-written-on-other-machines).

## On graphics cards

It runs through Metal on a Mac and Vulkan on Linux, and through CUDA on NVIDIA cards in a build with `--features cuda` ([Through CUDA](#through-cuda)). A card needs 64-bit integers in its shaders. Apple's M-series chips and NVIDIA cards under Vulkan have them, and are the cards it has run on. A conversation can be at most 2,048 positions long on a card, and a model's heads at most 128 wide.

- **A model the kernels can't run is refused** when the engine is made for the card, with the reason: heads wider than 128 or not a multiple of four, a product's weights bigger than one buffer the card binds, or more workgroups than the card starts in one direction ([`src/gpu/reach.rs`](src/gpu/reach.rs)).
- **A run's caches are refused when they don't fit** as the run starts, with room made for the caches of its sessions, still empty, and for the logits of the rows it picks at a time. They are one buffer on the card, and the kernels name a place in it with a 32-bit byte offset, so a run holds at most 4 GiB of caches, or less when the card binds less. Qwen3-32B's cache is 281 MB for a conversation of 2,048 positions, so a run holds 15 of them.
- **Any number of heads.** After the q, k and v product, a row's 64 threads share its heads, query heads first: thread t takes heads t, t + 64, t + 128 and so on. Each head is rescaled to Q16, normed when the model has query and key norms, then turned by its position. Qwen3-32B has 64 query heads and 8 key heads. Up to 64 heads in all, each thread takes one head, as it always did. `tests/many_heads.rs` runs 64, 72 and 136 heads on any card and compares the bytes with the Step path's.

- **Several cards** each hold a full copy, and a free one takes the next conversations. They can be of different makes.
- **A card that fails** is left out from then on, and its conversations run again on another. If the second card's words differ from ones already sent, the run is an error, because the first card was writing wrong words.
- **Work goes to a card in pieces of about a tenth of a second,** because Windows resets a card that is busy for more than two. `tests/short_pieces.rs` gives a card almost no time, so that every layer and every word is a piece of its own, and compares the bytes with the Step path's.
- **A model split over cards** makes room for a model too big for one. It is no faster than one card, because the cards take turns.

The tests run several cards as one card opened twice.

These have given the processor's answer byte for byte:

| Card | System | Models |
|---|---|---|
| Apple M4 Pro's own graphics | macOS, Metal | all seven scored models |
| Apple M5's own graphics | macOS, Metal | stories260K, SmolLM2-360M |
| NVIDIA RTX 3060 Ti, 8 GB, driver 621.40 | Windows 10, Vulkan | stories260K, SmolLM2-360M, Qwen3-4B |
| NVIDIA T4, 16 GB, driver 620.70.10 | Linux in a cloud container, CUDA 13.5 | stories260K, stories15M, SmolLM2-360M, Qwen3-4B |
| NVIDIA L4, 24 GB, driver 620.70.10 | Linux in a cloud container, CUDA 13.5 | stories260K, stories15M, SmolLM2-360M, Qwen3-4B, Qwen3-8B, Qwen3-14B |
| NVIDIA H100 80GB HBM3, driver 620.70.10 | Linux in a cloud container, CUDA 13.5 | stories260K, stories15M, SmolLM2-360M, Qwen3-4B, Qwen3-32B |

On the 3060 Ti, Qwen3-4B reads the question of 1,827 tokens in 8.8–8.9 s and writes one reply at 35.4–35.5 tokens/s, or 16 at once at 130 tokens/s in all. SmolLM2-360M takes 2.1 s, and writes at 72 and 408–417 tokens/s.

Through CUDA, Qwen3-4B on one run each:

| Card | Read a question of 1,827 tokens | One reply | 16 replies at once |
|---|---|---|---|
| NVIDIA T4 | 4.1 s | 36.9 tokens/s | 286 tokens/s |
| NVIDIA L4 | 2.0 s | 37.9 tokens/s | 348 tokens/s |
| NVIDIA H100 | 0.6 s | 72.0 tokens/s | 515 tokens/s |

On each of them Qwen3-4B also passed the node's card check (`/sync/check/<model>`) in 2–5 seconds.

The bigger Qwen3s, through CUDA, on one run each:

| Model | Card | Read a question of 1,827 tokens | One reply | 4 replies at once | 16 replies at once |
|---|---|---|---|---|---|
| Qwen3-8B | NVIDIA L4 | 2.9 s | 24.4 tokens/s | 86.9 tokens/s | 232 tokens/s |
| Qwen3-14B | NVIDIA L4 | 4.6 s | 14.2 tokens/s | 51.4 tokens/s | 144 tokens/s |
| Qwen3-32B | NVIDIA H100 | 2.7 s | 22.6 tokens/s | 77.7 tokens/s | 205 tokens/s |

**A product takes at most eight rows at a time** (`TRS` in [`src/gpu.rs`](src/gpu.rs)). It used to take 16. Every 8 to 12 seconds of steady work, the 3060 Ti then ran one piece of work with its products 8 to 34 times slower, and a piece of 0.2 s took 3.6 s, which Windows' usual limit doesn't allow. Why the driver does that isn't known. With eight rows and shorter pieces, the longest of about 19,000 pieces over 20 minutes took 0.40 s. Before trying a wider tile again, time every piece on an NVIDIA card, because a speed test alone doesn't show this.

`acc` in [`gemm.wgsl`](src/gpu/gemm.wgsl) has room for 16 rows though eight are used. With room for eight, an Apple M5 took 40% longer to read a question.

### Through CUDA

Some machines reach an NVIDIA card only through CUDA: AI clouds that leave Vulkan out of their containers, and cards in confidential computing mode, where NVIDIA supports CUDA programs only. A build with `--features cuda` (`neuron-llm`, `neuron-node`) reaches them there.

- **It is picked when the program starts.** If NVIDIA's driver finds a card, every card is reached through CUDA and Vulkan isn't used. Otherwise the cards go through Vulkan, as in a build without it. `neuron-llm cards` says `CUDA` and the version beside each card it reaches that way.
- **It needs** NVIDIA's driver, a card of compute capability 6.1 or later, and NVIDIA's runtime compiler (`libnvrtc.so.12`, in the CUDA toolkit or `pip install nvidia-cuda-nvrtc-cu12`). The kernels are built for the card when the engine starts, in a second or two. A card without the compiler is listed with the reason and left out.
- **The kernels are the Vulkan ones written for CUDA,** one file for each, with the same int8 products summed into int32 and the same rounding. The weights are packed by the same code, the work goes to the card in pieces sized the same way, and the card check, the right answers and the tests that compare with the Step path are the same. `tests/cuda.rs` adds made-up models wide enough to split the products and with more heads than a row has threads, and runs only on a CUDA card.
- **It builds without CUDA installed.** The driver and the compiler are opened when the program starts, so a build with the feature runs anywhere, and finds no CUDA card where there is none.

### Checking each card on its own

`--check` stops at the first card that fails. `neuron-node write` has to know which cards are good, so [`src/card_check.rs`](src/card_check.rs) gives a verdict for each.

- Every card is held to the model's right answers. A processor works them out once with the Step path, and the node serves them to every machine that writes for it (`/sync/check/<model>`). A card's own check then takes seconds.
- A card fails when its bytes differ, when it crashes, when it goes silent, or when a step takes too long. The verdict names the step, and the other cards' checks go on.
- A card that stops responding leaves its thread behind until the program ends, because the thread can't be stopped.
- Before a model is loaded, its file has to fit in the machine's free memory. On the processor, so does a second copy of the weights, turned for speed (`pool::machine_memory`), about as big as the file.
- A model is left out on a card without room for it. `neuron-node write --list-models` shows what each model needs. A card whose driver doesn't say how much memory is free is allowed to try.

### Checking a machine's cards

Do this before a new kind of card writes anything. On Ubuntu, with the card's driver installed, from the repository:

```bash
sudo apt-get install -y build-essential curl vulkan-tools mesa-vulkan-drivers   # the last is AMD's driver
vulkaninfo --summary                                                            # should list every card
curl -sSf https://sh.rustup.rs | sh -s -- -y && . "$HOME/.cargo/env"
packages/model/scripts/rig-check.sh        # a tiny model: every card proved in a minute or so
packages/model/scripts/rig-check.sh 4b     # Qwen3-4B: an 8 GB download, then every card proved and timed
```

The report is kept in `packages/model/target/rig-report.txt`. `CARDS=0,2` picks cards, and `CARDS=0+1` splits the model over two. Qwen3-4B needs 4.0 GB for its weights on a card, plus 151 MB for each full conversation and some working room.

On a rented machine, take a whole virtual machine and not a container, since containers often leave Vulkan out.
