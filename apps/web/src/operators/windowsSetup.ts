import type { ComputerSetup } from "./computers.ts";

export const WINDOWS: ComputerSetup = {
  noun: "Windows PC",
  shell: "Use PowerShell.",
  archive: "windows-x86_64.zip",
  check:
    "`Get-FileHash <the zip>` and compare the hash it prints with the one in the `.sha256` file",
  unpack: "`Expand-Archive <the zip>`",
  program: ".\\neuron-node.exe",
  writeDir: '"$HOME\\neuron-operator"',
  writeKey: '"$HOME\\neuron-operator\\operator-key.json"',
  checkDir: '"$HOME\\neuron-chain"',
  card: "the graphics card's current driver",
  build: [
    "Check that Git is installed: `git --version`. If not, install Git for Windows.",
    "Install Rust with the GNU setup: download rustup-init.exe from https://rustup.rs and run `.\\rustup-init.exe -y --default-host x86_64-pc-windows-gnu`. Then open a new PowerShell so `cargo` is found.",
    "Install MinGW-w64 from https://winlibs.com: the UCRT build for 64-bit Windows. Unzip it and put its `mingw64\\bin` folder on PATH. `gcc --version` and `dlltool --version` have to work in a new PowerShell.",
  ],
  built: "apps\\chain\\target\\release\\neuron-node.exe",
  background:
    "Keep it running in the background: make a Task Scheduler task for each command above that runs at logon, whether or not a window is open, restarts it if it stops, and starts it in the folder that holds the program. Start each task once now, and show me that it is running.",
};
