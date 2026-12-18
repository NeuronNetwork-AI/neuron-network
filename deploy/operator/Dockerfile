FROM rust:1.98.1-bookworm AS build
RUN apt-get update && apt-get install -y --no-install-recommends clang && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY llm/Cargo.toml llm/Cargo.lock llm/
COPY llm/core llm/core
COPY llm/cli llm/cli
COPY llm/engine llm/engine
COPY rollup/Cargo.toml rollup/Cargo.lock rollup/
COPY rollup/sequencer rollup/sequencer
COPY rollup/node rollup/node
RUN cargo build --release --locked --manifest-path rollup/Cargo.toml -p neuron-node --features gpu

FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates libvulkan1 mesa-vulkan-drivers \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 10001 neuron \
 && mkdir /data && chown neuron /data
COPY --from=build /src/rollup/target/release/neuron-node /usr/local/bin/neuron-node
ENV NVIDIA_VISIBLE_DEVICES=all NVIDIA_DRIVER_CAPABILITIES=compute,utility,graphics
USER neuron
VOLUME /data
ENTRYPOINT ["neuron-node", "write", "--data-dir", "/data"]
CMD ["--for", "https://neuronnetwork.dev"]
