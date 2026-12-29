(() => {
  const SITE = "https://neuronnetwork.dev";
  const REPO = "https://github.com/NeuronNetwork-AI/neuron-network";

  const COMPUTERS = {
    windows: {
      noun: "Windows PC",
      shell: "Use PowerShell.",
      archive: "windows-x86_64.zip",
      check: "`Get-FileHash <the zip>` and compare the hash it prints with the one in the `.sha256` file",
      unpack: "`Expand-Archive <the zip>`",
      program: ".\\neuron-node.exe",
      writeDir: '"$HOME\\neuron-operator"',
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
    },
    mac: {
      noun: "Mac",
      shell: "Use the Terminal app.",
      archive: "macos-arm64.tar.gz",
      check: "`shasum -a 256 --check <the archive>.sha256`",
      unpack: "`tar -xzf <the archive>`",
      program: "./neuron-node",
      writeDir: "~/neuron-operator",
      checkDir: "~/neuron-chain",
      card: "an Apple chip (the download is for Apple chips only)",
      build: [
        "Install Apple's command line tools: `xcode-select --install`, if `git --version` doesn't work yet.",
        "Install Rust from https://rustup.rs, then open a new Terminal so `cargo` is found.",
      ],
      built: "apps/chain/target/release/neuron-node",
      background:
        "Keep it running in the background: write a launchd agent in ~/Library/LaunchAgents for each command above, with RunAtLoad and KeepAlive on and the folder that holds the program as its working directory, and load it with `launchctl load`. Show me that each one is running.",
    },
    linux: {
      noun: "Linux machine",
      shell: "Use a terminal.",
      archive: "linux-x86_64.tar.gz",
      check: "`sha256sum --check <the archive>.sha256`",
      unpack: "`tar -xzf <the archive>`",
      program: "./neuron-node",
      writeDir: "~/neuron-operator",
      checkDir: "~/neuron-chain",
      card: "the graphics card's driver and the Vulkan loader (`libvulkan1` on Debian and Ubuntu; an AMD card also needs `mesa-vulkan-drivers`)",
      build: [
        "Install Git, a C compiler and clang (`sudo apt install git build-essential clang` on Debian and Ubuntu).",
        "Install Rust from https://rustup.rs, then open a new terminal so `cargo` is found.",
      ],
      built: "apps/chain/target/release/neuron-node",
      background:
        "Keep it running in the background: write a systemd user service for each command above, with Restart=always and the folder that holds the program as its working directory, enable and start it with `systemctl --user enable --now`, and run `loginctl enable-linger` so it runs after I log out and after a restart. Show me that each one is running.",
    },
  };

  const numbered = (lines) => lines.map((line, i) => `${i + 1}. ${line}`).join("\n");

  function jobsOf({ write, check }) {
    if (write && check) return "write Neuron Network's answers on its graphics card, and keep a copy of the chain and check it";
    if (write) return "write Neuron Network's answers on its graphics card";
    return "keep a copy of Neuron Network's chain and check it";
  }

  function prompt(choice) {
    const pc = COMPUTERS[choice.computer];
    const run = (args) => `${pc.program} ${args}`;
    const getIt = [
      `Get the program. Open ${REPO}/releases/latest and download the file whose name ends in \`${pc.archive}\`, with its \`.sha256\` file beside it. Check it: ${pc.check}. Stop and tell me if they differ. Unpack it with ${pc.unpack}, and work in the folder it makes.`,
      `If that page has no such download, build the program from the code instead:\n${pc.build.map((b) => `   - ${b}`).join("\n")}\n   - \`git clone ${REPO}.git\`, then in \`neuron-network/apps/chain\`: \`cargo build --release --locked -p neuron-node --features gpu\`. The first build takes a while. The program is then \`${pc.built}\`; use it wherever the steps below say \`${pc.program}\`.`,
    ];
    const writeSteps = [
      `For writing answers it needs ${pc.card}. Check that the card is there before going on.`,
      `List the models it can write with:\n   ${run(`write --for ${SITE} --data-dir ${pc.writeDir} --list-models`)}\n   It prints each one's address, the size of its download and whether it fits this ${pc.noun}. Show me the list and ask me which ones to host. It downloads those and no others.`,
      `Start it writing answers, with the addresses I chose after --models, separated by commas:\n   ${run(`write --for ${SITE} --data-dir ${pc.writeDir} --models ADDRESSES`)}\n   On its first start it prints "made this operator's key: " followed by the machine's address, then checks the card. Give me that address and the name of the card it loaded on. If the card check fails, show me what it printed.`,
      `Link the machine to my wallet: I connect my wallet on ${SITE}/operators/, enter the address under "Link your machines to your wallet" and approve the message. The page then gives me a \`neuron-node link\` command. Run it here within five minutes, with \`${pc.program}\` and the same --data-dir. Once my wallet passes the network's NEURON check, the machine is let in by itself and starts writing.`,
    ];
    const checkSteps = [
      `Start it checking the chain:\n   ${run(`follow --from ${SITE} --chain-id 1 --accept-upgrades --data-dir ${pc.checkDir}`)}\n   The first start downloads the chain's files, a few hundred megabytes, and checks each one. It then runs every new block again and sends one signed report a day. It shows up on ${SITE}/operators/ as Pending after its first report, and as a listed node within two days.`,
    ];
    const steps = [...getIt, ...(choice.write ? writeSteps : []), ...(choice.check ? checkSteps : [])];
    steps.push(choice.background ? pc.background : `Leave ${choice.write && choice.check ? "both commands" : "it"} running in ${choice.write && choice.check ? "their own windows" : "its window"}. Ctrl-C stops it, and started again with the same command it carries on.`);
    const facts = [
      "It needs no open port and no account. Its key is kept in its --data-dir, signs its work, and holds no funds.",
      ...(choice.write ? ["Every answer it writes is read again on another machine before a block holds it. Three wrong answers take it out."] : []),
      "Nothing is paid for this yet.",
    ];
    return `Set up this ${pc.noun} to ${jobsOf(choice)}. ${pc.shell} Ask me before you install or change anything other than what these steps name.\n\n${numbered(steps)}\n\nGood to know: ${facts.join(" ")}`;
  }

  const api = { prompt, computers: Object.keys(COMPUTERS) };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
    return;
  }

  const $ = (s, r = document) => r.querySelector(s);
  const dialog = $("[data-join]");
  if (!dialog) return;
  const form = $("[data-join-form]", dialog);
  const preview = $("[data-join-prompt]", dialog);
  const copy = $("[data-join-copy]", dialog);
  const note = $("[data-join-note]", dialog);

  const guess = () => {
    const p = `${navigator.userAgentData?.platform || ""} ${navigator.platform || ""} ${navigator.userAgent || ""}`.toLowerCase();
    if (p.includes("win")) return "windows";
    if (p.includes("mac")) return "mac";
    return "linux";
  };

  const chosen = () => ({
    write: form.elements.write.checked,
    check: form.elements.check.checked,
    computer: form.elements.computer.value,
    background: form.elements.background.checked,
  });

  function render() {
    const c = chosen();
    const none = !c.write && !c.check;
    note.hidden = !none;
    copy.disabled = none;
    preview.textContent = none ? "" : prompt(c);
  }

  function open() {
    if (!form.elements.computer.value) form.elements.computer.value = guess();
    render();
    dialog.showModal();
  }

  form.addEventListener("change", render);
  form.addEventListener("submit", (e) => e.preventDefault());
  $("[data-join-close]", dialog).addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(preview.textContent);
      copy.textContent = "Copied";
    } catch {
      copy.textContent = "Select it and copy";
    }
    setTimeout(() => (copy.textContent = "Copy the setup"), 1800);
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-join-open]")) open();
  });
  window.NeuronJoin = { open };
})();
