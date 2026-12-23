# apps/chain/deploy/operator

The package an operator runs so their graphics card writes the model's answers for the chain. It runs `neuron-node write` ([apps/chain/README.md](../../README.md#answers-written-on-other-machines), [docs/outside-cards.md](../../../../docs/outside-cards.md)), built with the engine on the card. The Operators page tells operators how to use it.

## Download

Each version has a download for Windows, Mac (Apple chips) and Linux on the [releases page](https://github.com/NeuronNetwork-AI/neuron-network/releases/latest), with a `.sha256` file beside each. The downloads are not signed, so Windows and macOS show a warning on the first run. Check a download, unpack it and run it:

```bash
sha256sum --check neuron-node-<version>-linux-x86_64.tar.gz.sha256
tar -xzf neuron-node-<version>-linux-x86_64.tar.gz
./neuron-node-<version>-linux-x86_64/neuron-node write --for https://neuronnetwork.dev
```

On a Mac use `shasum -a 256 --check`. On Windows, `Get-FileHash <file>` prints the hash to compare with the `.sha256` file, `Expand-Archive` unpacks the zip, and `neuron-node.exe write --for https://neuronnetwork.dev` runs it. The only setup is the graphics card's driver, and on Linux the Vulkan loader (`libvulkan1` on Debian and Ubuntu; an AMD card also needs the Mesa Vulkan driver, `mesa-vulkan-drivers`). The Linux program is not the Docker package: building from the code (below) stays the other way. A new version is made by pushing a tag like `v0.1.0`, which runs [release.yml](../../../../.github/workflows/release.yml). Running that workflow by hand from the Actions tab builds the three downloads without publishing them.

## What it needs

- Linux and Docker.
- A graphics card with Vulkan. An NVIDIA card needs NVIDIA's driver and the NVIDIA Container Toolkit. An AMD card uses the Mesa driver in the image.
- Disk, memory and a card with room for each model it hosts:

  | Model | Disk | Free memory | Free memory without a card | Card |
  |---|---|---|---|---|
  | Qwen3-4B | 4.0 GB | 4.0 GB | 8.1 GB | 8 GB should be enough |
  | SmolLM2-360M | 0.4 GB | 0.4 GB | 0.7 GB | under 1 GB |

  The memory adds up over the models, because the machine keeps every one it hosts loaded. A model that doesn't fit isn't offered, and the log says what it needs and what is free. The machine goes on with the others.

This package is for Linux. Docker on Windows passes an NVIDIA card through for CUDA, not Vulkan, so the engine would see no card there. Windows runs the program itself instead (below).

## Build and run (Docker)

```bash
docker build -t neuron-operator -f apps/chain/deploy/operator/Dockerfile https://github.com/NeuronNetwork-AI/neuron-network.git#main
docker run -d --name neuron-operator --restart unless-stopped --gpus all -v neuron-operator:/data neuron-operator
docker logs neuron-operator
```

On an AMD card, `--device /dev/dri` replaces `--gpus all`.

- The first start makes the machine's key in the `neuron-operator` volume and prints its address. That address goes on the node's list before the machine gets work (`neuron-node invite`, [apps/api/deploy/README.md](../../../api/deploy/README.md#answers-written-on-other-machines)). It asks every 30 seconds until then.
- Every start checks each card before it asks for work ([how](../../README.md#answers-written-on-other-machines)). The log names a card that fails and what it got wrong, and the other cards still work. If none passes, the program stops, and Docker's `--restart unless-stopped` starts it and the check again: look in `docker logs`, and run `docker stop neuron-operator` until the card is fixed.
- The machine calls the node and needs no open port.
- Choosing models: `docker run --rm -v neuron-operator:/data neuron-operator --list-models` prints the chain's models with the size of each download, the memory each needs on this machine and on each card, and whether it fits. To host only some, start the container with `--models <address>,<address>`. Without it the machine hosts every model the chain has when it starts. A model the chain adds later waits until you add it to the list: stop the container, start it again with the new list on the same volume, and nothing already downloaded is fetched again. A model on the list that the chain doesn't have, or that your card can't run, stops the machine and is named in the log.
- Another chain's node: `docker run ... neuron-operator --for <its address>`.
- To update, build again and start a new container with the same volume. The key and the models carry over.

## Checking the chain on the same machine

A machine that also checks the chain (`neuron-node follow`) needs memory for that too. The checker keeps its own copy of each model whose answers it runs again: 4.0 GB for Qwen3-4B, or about 8.1 GB without a card, on top of what the chain itself takes. If a model doesn't fit, the checker takes its answers as recorded and says so in its log and on the Operators page.

## On Windows

To build it yourself instead of using the download, build it from the code and run it in PowerShell. It needs Git, Rust installed with the GNU setup, and MinGW-w64 (the UCRT build from winlibs.com) with its `mingw64\bin` on PATH.

```powershell
.\rustup-init.exe -y --default-host x86_64-pc-windows-gnu
git clone https://github.com/NeuronNetwork-AI/neuron-network.git
cd neuron-network\apps\chain
cargo build --release --locked -p neuron-node --features gpu
.\target\release\neuron-node.exe write --for https://neuronnetwork.dev --data-dir "$HOME\neuron-operator"
```

- Tried on one PC with an RTX 3060, against a test chain on the same PC with the small test model (stories260K): it got the model, started it on the card and asked for work. It wrote no answers in that test.
- With Qwen3-4B, the card stopped mid-answer on that PC ("Parent device is lost"). Windows may be resetting a card that stays busy for more than 2 seconds. That hasn't been checked. A card that stops like that during the check at the start now counts as failed and isn't offered. That hasn't been tried on Windows.
- The MSVC setup of Rust hasn't been tried.

## Linking to a wallet

To be let in without the team, link the machine to your wallet on the [Operators page](https://neuronnetwork.dev/operators/): connect the wallet, enter the machine's address and sign. The page shows a command to run on the machine, with the same data dir, which signs the link with the machine's key as well. A link signed by only one side is refused. Once the machine has asked to join and the wallet passes the site's gate, it is let in by itself. When the wallet stops passing, the machine is paused within about 30 seconds and carries on by itself when it passes again. The log says it is paused and why. A linked machine gets a quarter of a full share of requests until it has 100 correct answers. Once three machines of a wallet are taken out for wrong answers, the wallet is blocked until the team lets it lend again.

```bash
neuron-node link --to https://neuronnetwork.dev --data-dir "$HOME/neuron-operator" --wallet WALLET --at TIME --signature SIGNATURE
```

## Joining

Operators are invited for now. A machine asks to join by itself: the first time `neuron-node write` finds that the node doesn't list its key, it sends one request, signed by that key, and asks again every 30 seconds for work until it is let in. The request holds the machine's address and nothing else, so no account is needed. Whoever runs the node reads the requests with `neuron-node invite --requests` and lets a machine in with `neuron-node invite --add`, with no deploy ([apps/api/deploy/README.md](../../../api/deploy/README.md#answers-written-on-other-machines)). The person sees whether the address is waiting or let in on [the Operators page](https://neuronnetwork.dev/operators/), and the machine starts writing on its own once it is.
