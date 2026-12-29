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
RUN cargo build --release --locked --manifest-path apps/chain/Cargo.toml -p neuron-node --features gpu

FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates libvulkan1 mesa-vulkan-drivers \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 10001 neuron \
 && mkdir /data && chown neuron /data
COPY --from=build /src/apps/chain/target/release/neuron-node /usr/local/bin/neuron-node
ENV NVIDIA_VISIBLE_DEVICES=all NVIDIA_DRIVER_CAPABILITIES=compute,utility,graphics
USER neuron
VOLUME /data
ENTRYPOINT ["neuron-node", "write", "--data-dir", "/data"]
CMD ["--for", "https://neuronnetwork.dev"]
