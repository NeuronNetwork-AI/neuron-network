FROM rust:1.98.1-bookworm AS build
RUN apt-get update && apt-get install -y --no-install-recommends clang && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY model/Cargo.toml model/Cargo.lock model/
COPY model/core model/core
COPY model/cli model/cli
COPY model/engine model/engine
COPY chain/Cargo.toml chain/Cargo.lock chain/
COPY chain/sequencer chain/sequencer
COPY chain/node chain/node
RUN cargo build --release --locked --manifest-path chain/Cargo.toml -p neuron-node --features gpu

FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates libvulkan1 mesa-vulkan-drivers \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 10001 neuron \
 && mkdir /data && chown neuron /data
COPY --from=build /src/chain/target/release/neuron-node /usr/local/bin/neuron-node
ENV NVIDIA_VISIBLE_DEVICES=all NVIDIA_DRIVER_CAPABILITIES=compute,utility,graphics
USER neuron
VOLUME /data
ENTRYPOINT ["neuron-node", "write", "--data-dir", "/data"]
CMD ["--for", "https://neuronnetwork.dev"]
