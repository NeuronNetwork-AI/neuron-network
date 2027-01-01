import type { ComputerSetup } from "./computers.ts";

export const LINUX: ComputerSetup = {
  noun: "Linux machine",
  shell: "Use a terminal.",
  archive: "linux-x86_64.tar.gz",
  check: "`sha256sum --check <the archive>.sha256`",
  unpack: "`tar -xzf <the archive>`",
  program: "./neuron-node",
  writeDir: "~/neuron-operator",
  writeKey: "~/neuron-operator/operator-key.json",
  checkDir: "~/neuron-chain",
  card: "the graphics card's driver and the Vulkan loader (`libvulkan1` on Debian and Ubuntu; an AMD card also needs `mesa-vulkan-drivers`)",
  build: [
    "Install Git, a C compiler and clang (`sudo apt install git build-essential clang` on Debian and Ubuntu).",
    "Install Rust from https://rustup.rs, then open a new terminal so `cargo` is found.",
  ],
  built: "apps/chain/target/release/neuron-node",
  background:
    "Keep it running in the background: write a systemd user service for each command above, with Restart=always and the folder that holds the program as its working directory, enable and start it with `systemctl --user enable --now`, and run `loginctl enable-linger` so it runs after I log out and after a restart. Show me that each one is running.",
};
