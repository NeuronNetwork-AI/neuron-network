# The API server, always on: a Neuron rollup node with the LLM program at genesis, and the
# driver (apps/api/server.ts) that keeps the characters talking on it, turn after turn.
# Built by Railway from the repo root (service variable
# RAILWAY_DOCKERFILE_PATH=deploy/terminal/Dockerfile). The site proxies its feed at /feed.

# ---- build: the rollup node, the model tool, the weights ----
# Rust 1.98.1: the node is built on Agave 4.4 (apps/chain/rust-toolchain.toml).
FROM rust:1.98.1-bookworm AS build
RUN apt-get update && apt-get install -y --no-install-recommends clang && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY packages/model/Cargo.toml packages/model/Cargo.lock packages/model/
COPY packages/model/core packages/model/core
COPY packages/model/cli packages/model/cli
COPY packages/model/engine packages/model/engine
COPY packages/model/private-machine packages/model/private-machine
COPY apps/chain/Cargo.toml apps/chain/Cargo.lock apps/chain/
COPY apps/chain/sequencer apps/chain/sequencer
COPY apps/chain/node apps/chain/node
# The node twice on x86-64: as is, and for CPUs with AVX2 (x86-64-v3), where the model's int8
# math vectorizes. On Railway's Xeons a Step takes 19 ms instead of 36. The math is whole
# numbers only, so both compute exactly the same; start.sh picks the AVX2 build when the
# machine has it.
RUN cargo build --release --locked --manifest-path apps/chain/Cargo.toml -p neuron-node \
 && cargo build --release --locked --manifest-path packages/model/Cargo.toml -p neuron-llm \
 && mkdir -p /out && cp apps/chain/target/release/neuron-node /out/ \
 && if [ "$(uname -m)" = x86_64 ]; then \
      RUSTFLAGS="-C target-cpu=x86-64-v3" cargo build --release --locked --manifest-path apps/chain/Cargo.toml -p neuron-node --target-dir apps/chain/target-avx2 \
      && cp apps/chain/target-avx2/release/neuron-node /out/neuron-node-avx2; \
    fi
# Satoshi's two weights come with them (NEURON_FETCH_FONTS, into packages/model/weights/fonts), for the
# pictures of readers' characters; if they can't be had the build goes on without them.
# The models and tokenizers (pinned by sha256 in fetch.sh), SmolLM2-360M-Instruct included;
# the scorecard's evaluation stories aren't needed here. SmolLM2 is converted to the on-chain
# format here (it takes about 3 GB of memory, once), with a context of 2,048 positions; only
# its tokenizer and config stay beside the converted model. Of Qwen3-4B-Instruct and Qwen3-8B only
# the tokenizer and config come along (11 MB each; Qwen3-14B and 32B use Qwen3-8B's): a model
# added to the chain later is read from the node's own copy, and the driver needs its tokenizer
# to talk to it (TERMINAL_CHAT_MODELS).
COPY packages/model/scripts/fetch.sh packages/model/scripts/fetch.sh
RUN NEURON_FETCH_SCORECARD=0 NEURON_FETCH_SMOLLM2=1 NEURON_FETCH_QWEN3_4B=tokenizer NEURON_FETCH_QWEN3_8B=tokenizer NEURON_FETCH_FONTS=1 sh packages/model/scripts/fetch.sh \
 && packages/model/target/release/neuron-llm convert --hf smollm2-360m-instruct --ctx 2048 \
 && rm packages/model/weights/smollm2-360m-instruct/model.safetensors

# ---- run ----
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /out/ apps/chain/target/release/
COPY --from=build /src/packages/model/target/release/neuron-llm packages/model/target/release/neuron-llm
# neuron-llm reads its weights from where it was built (packages/model/cli/../weights = /src/packages/model/weights)
# and writes the converted model there, so they keep that path. The path goes through
# packages/model/cli, which must exist for `..` to resolve.
COPY --from=build /src/packages/model/weights /src/packages/model/weights
RUN mkdir -p /src/packages/model/cli && ln -s packages/model /src/llm
# Third-party notices travel with the weights: SmolLM2's Apache-2.0 license, and stories15M's
# vocabulary, the Llama 2 tokenizer (its license asks for a copy of the agreement and a
# "Notice" file).
COPY NOTICE /src/packages/model/weights/NOTICE
COPY LICENSES /src/packages/model/weights/LICENSES
COPY NOTICE NOTICE
COPY LICENSES LICENSES
# The LLM program's rollup build (sol_infer). Built with `npm run model:build-programs`;
# see apps/api/deploy/README.md for its sha256 and how to refresh it.
COPY apps/api/deploy/neuron_llm_rollup.so apps/chain/target/deploy/neuron_llm_rollup.so
COPY apps/api apps/api
COPY packages/model-client packages/model-client
COPY packages/private-question packages/private-question
COPY packages/model/scripts packages/model/scripts
RUN mkdir deploy llm \
 && ln -s api apps/terminal \
 && ln -s ../apps/api/deploy deploy/terminal \
 && ln -s apps/chain rollup \
 && ln -s ../packages/model/target llm/target \
 && ln -s server.ts apps/api/server.cjs \
 && ln -s ../apps/api/server.ts llm/terminal.cjs \
 && for script in asks-backup picks-backup profiles-backup story-backup pages-check; do \
      ln -s "$script.ts" "apps/api/scripts/$script.cjs" && ln -s "../apps/api/scripts/$script.ts" "llm/$script.cjs" || exit 1; \
    done \
 && ln -s ../packages/model/scripts/close.ts llm/close.cjs \
 && ln -s ../packages/model/scripts/live.ts llm/live.cjs \
 && ln -s ../packages/model/scripts/replay.ts llm/replay.cjs \
 && ln -s ../packages/model/scripts/run-chain.ts llm/run-chain.cjs \
 && ln -s ../packages/model/scripts/story-check.ts llm/story-check.cjs \
 && for script in close live replay run-chain story-check; do ln -sf "$script.ts" "packages/model/scripts/$script.cjs" || exit 1; done
COPY packages/lane-client/index.ts packages/lane-client/client.ts packages/lane-client/lane.ts packages/lane-client/sender.ts packages/lane-client/tokenizer.ts packages/lane-client/errors.ts packages/lane-client/package.json packages/lane-client/
# What a picture of a reader's character is drawn from (apps/api/profile/picture-files.ts): the mark, the smoke
# behind it and JetBrains Mono, each where the repo has it. Satoshi came with the weights.
COPY apps/site/brand/neuron-mark.png apps/site/brand/neuron-mark.png
COPY apps/site/fonts/jetbrains-mono.woff2 apps/site/fonts/jetbrains-mono.woff2
COPY docs/brand/neuron-background-3000x1000.png docs/brand/neuron-background-3000x1000.png
# The model the characters run on: SmolLM2-360M-Instruct, placed in the chain's first block.
# What carries on between deploys, on a Railway volume mounted at /data: the chain itself
# (TERMINAL_WORK: its keys, genesis, snapshots and block archives) and where the story is.
ENV NODE_ENV=production PORT=8080 NEURON_MODEL=smollm2-360m-instruct TERMINAL_STATE=/data/terminal-state.json TERMINAL_WORK=/data/chain NEURON_FONTS=/src/packages/model/weights/fonts
EXPOSE 8080
# Listen on the private network (IPv6 and IPv4), pace turns for reading, and keep one chain
# going: the node snapshots it and archives old blocks, so memory and disk stay bounded.
CMD ["sh", "apps/api/deploy/start.sh", "--host", "::", "--pause-ms", "2500", "--keep-chain"]
