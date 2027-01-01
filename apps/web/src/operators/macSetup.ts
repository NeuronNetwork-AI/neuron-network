import type { ComputerSetup } from "./computers.ts";

export const MAC: ComputerSetup = {
  noun: "Mac",
  shell: "Use the Terminal app.",
  archive: "macos-arm64.tar.gz",
  check: "`shasum -a 256 --check <the archive>.sha256`",
  unpack: "`tar -xzf <the archive>`",
  program: "./neuron-node",
  writeDir: "~/neuron-operator",
  writeKey: "~/neuron-operator/operator-key.json",
  checkDir: "~/neuron-chain",
  card: "an Apple chip (the download is for Apple chips only)",
  build: [
    "Install Apple's command line tools: `xcode-select --install`, if `git --version` doesn't work yet.",
    "Install Rust from https://rustup.rs, then open a new Terminal so `cargo` is found.",
  ],
  built: "apps/chain/target/release/neuron-node",
  background:
    "Keep it running in the background: write a launchd agent in ~/Library/LaunchAgents for each command above, with RunAtLoad and KeepAlive on and the folder that holds the program as its working directory, and load it with `launchctl load`. Show me that each one is running.",
};
