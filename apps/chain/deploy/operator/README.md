# The operator package

The operator package puts a graphics card to work for Neuron Network: it writes the open models' answers that the chain's blocks record, and every answer it sends is checked before a block holds it. It comes as a download for Windows, Mac and Linux, or a Docker image for Linux. Both run `neuron-node write`. What it does, its options and what a wrong or late answer means are in the [chain's README](../../README.md#on-the-machine-that-writes). The [Operators page](https://neuronnetwork.dev/operators/) has the same steps for each kind of computer.

To check the chain instead of writing for it, see [Following a chain](../../README.md#following-a-chain).

## Download

Get the file for Windows, Mac (Apple chips) or Linux from the [releases page](https://github.com/NeuronNetwork-AI/neuron-network/releases/latest), with the `.sha256` file beside it. **Windows and macOS warn you on the first run,** because the downloads carry no code signature. Check the file against its `.sha256`, unpack it and run it:

```bash
sha256sum --check neuron-node-<version>-linux-x86_64.tar.gz.sha256
tar -xzf neuron-node-<version>-linux-x86_64.tar.gz
cd neuron-node-<version>-linux-x86_64
./neuron-node models --for https://neuronnetwork.dev --data-dir ~/neuron-operator --job write
./neuron-node write --for https://neuronnetwork.dev --data-dir ~/neuron-operator --models <address>,<address>
```

The first `neuron-node` command tests the machine: it says what cards and memory it found and whether the machine is sealed, then shows the models it can write answers with. Without `--job write` it shows every model, with why one doesn't fit. The machine downloads and serves the ones you name in the second, and no others ([more](../../README.md#on-the-machine-that-writes)).

- **On a Mac,** check with `shasum -a 256 --check`.
- **On Windows,** `Get-FileHash <file>` prints the hash to compare with the `.sha256` file, `Expand-Archive` unpacks the zip, and `.\neuron-node.exe write --for https://neuronnetwork.dev --data-dir "$HOME\neuron-operator" --models <address>,<address>` runs it.
- **The card's driver** has to be installed. Linux also needs the Vulkan loader (`libvulkan1` on Debian and Ubuntu), and for an AMD card `mesa-vulkan-drivers`.
- **Room for the models.** Qwen3-4B takes about 4 GB of disk and 4 GB of free memory, and a card with 8 GB should be enough for it. SmolLM2-360M takes 0.4 GB of each, and under 1 GB on the card. Without a card, a model takes about twice the memory: 8.1 GB and 0.7 GB. The machine keeps every model it hosts in memory, so add them up. If it also checks the chain, that takes the same again.

## Docker, on Linux

An NVIDIA card needs NVIDIA's driver and the NVIDIA Container Toolkit. For an AMD card, use `--device /dev/dri` in place of `--gpus all`. Docker on Windows doesn't pass a card through for Vulkan, so use the download there.

```bash
docker build -t neuron-operator -f apps/chain/deploy/operator/Dockerfile https://github.com/NeuronNetwork-AI/neuron-network.git#main
docker run --rm --gpus all -v neuron-operator:/data neuron-operator --for https://neuronnetwork.dev --list-models
docker run -d --name neuron-operator --restart unless-stopped --gpus all -v neuron-operator:/data neuron-operator --for https://neuronnetwork.dev --models <address>,<address>
docker logs neuron-operator
```

- **Keep the `neuron-operator` volume.** It holds the machine's key, the models and which ones you chose. To update, build again and start a new container with the same volume.
- **If no card passes the check at the start,** the program stops and Docker starts it again, over and over. Look in `docker logs`, and run `docker stop neuron-operator` until the card is fixed.
- **Name the models the first time.** With no choice kept in the volume, the program shows the list and stops, and Docker starts it again, over and over. A container from before choices were kept carries on with the models in its volume.
- **Options go after the image's name, and always with `--for`,** because they replace the one the image has. To change the models, stop and remove the container, and start it again with other `--models` on the same volume. For another chain, give its node's address to `--for`, and use another volume.

## Being let in

The first start prints the machine's address and asks the node to let it in. The machine asks for work every 30 seconds until then, and starts by itself. The [Operators page](https://neuronnetwork.dev/operators/) shows whether an address is waiting or let in. There are two ways in:

- **The team lets it in** (`neuron-node invite`, in the [deploy guide](../../../api/deploy/README.md#answers-written-on-other-machines)).
- **You link it to your wallet** on the Operators page: connect the wallet, enter the machine's address and sign. The page then shows a command. Run it on the machine within five minutes, with the machine's own data dir, so that the machine's key signs too:

  ```bash
  neuron-node link --to https://neuronnetwork.dev --data-dir ~/neuron-operator --words WORDS --signature SIGNATURE
  ```

  Once the wallet passes the site's gate, the machine is let in.

A linked machine:

- is paused within about 30 seconds when its wallet stops passing, and carries on when it passes again. The log says why;
- gets a quarter of a full share of requests until it has 100 correct answers.

Once three machines of a wallet are out for wrong answers, the wallet is blocked until the team lets it lend again.

## Updating

- **How you hear of it.** While the network runs a newer version, the machine's log says so when it starts and once a day after that, with both versions and where to get the newest. The Operators page marks the machine as older. Nothing is downloaded or installed without you.
- **To update,** stop the machine, get the newest release and start it again with the same data dir. It keeps its key, its models and its place on the list.
- **When a version is about to get no more work,** the log names the day it starts. From that day an older machine gets no work and can't ask to be let in, and its log says why. Answers it was already writing are still taken.
- **A machine that only checks the chain** hears of a newer version the same way, and is never turned away for its version.

Version 0.1.0 doesn't look for newer ones. It only learns that it is too old when it is turned away.

## Building it on Windows

You need Git, Rust with the GNU setup, and MinGW-w64 (the UCRT build from winlibs.com) with its `mingw64\bin` on PATH. In PowerShell:

```powershell
.\rustup-init.exe -y --default-host x86_64-pc-windows-gnu
git clone https://github.com/NeuronNetwork-AI/neuron-network.git
cd neuron-network\apps\chain
cargo build --release --locked -p neuron-node --features gpu
.\target\release\neuron-node.exe write --for https://neuronnetwork.dev --data-dir "$HOME\neuron-operator" --models <address>,<address>
```

These steps use Rust's GNU setup, the one that has been built on Windows.

**If a card stops while it works,** the log names it and gives the reason, such as "Parent device is lost". The machine's other cards carry on, and take over what it was writing. The stopped card gets no work until you restart the program. Before that, check that its driver is up to date, that it isn't overheating or overclocked, and that no other program keeps it busy.

**Windows with an NVIDIA card.** On a PC with an RTX 3060, the small test model started and asked for work. With Qwen3-4B the card stopped mid-answer ("Parent device is lost"). Windows resets a card that stays busy for more than 2 seconds, which fits. A card that stops like that during the check at the start is left out.

On another PC, with an RTX 3060 Ti (driver 621.40, Windows 10), the same thing was found and fixed: now and then the card took 3.6 seconds over work that normally takes 0.2. After the fix, both models ran for 20 minutes without a pause, every answer matched the processor's byte for byte, and no piece of work took longer than 0.4 seconds. The fix comes with the release after 0.1.0. **It hasn't been tried yet on a PC that resets a card after 2 seconds,** because this one waits 8 ([#49](https://github.com/NeuronNetwork-AI/neuron-network/issues/49)).

## Making a release

Pushing a tag such as `v0.1.0` builds the three downloads ([release.yml](../../../../.github/workflows/release.yml)). Running that workflow by hand from the Actions tab builds them without publishing.

- Each download is added to the release as soon as it is built, with its `.sha256` file. The release page says which ones are still being built.
- GitHub drops a Mac build when no Mac with an Apple chip is free for 15 minutes. The build then runs on a Mac with an Intel chip, which makes the same Apple chip download, and after that once more on an Apple chip.
- If a download still isn't built, the release page says so, and a ticket opens with a link to the run. Choose "Re-run failed jobs" there to try again.
- A file already on the release is never replaced.
- GitHub marks the whole run as failed when any try failed, even if a later one made the download. Its last job, "Every download is there", passes when the release has all three.
