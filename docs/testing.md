# How the tests work

The tests hold Neuron Network to what it promises: the same answer on every machine, blocks that replay to the same hashes, and checkpoints on Solana that match the chain. Every suite and the command that runs it is in the [root README](../README.md#tests). This page says what the tests themselves don't show.

## A test for a bug that isn't fixed yet

A test always says what the code should do. When the code does something else, the test is marked instead of being changed to match, and the mark turns the test red the day the bug is fixed.

- In JavaScript and TypeScript, the body goes inside `failsUntilFixed("what is wrong", ...)`, from [`tests/shared/fails-until-fixed.ts`](../tests/shared/fails-until-fixed.ts). It passes as long as one of the test's own checks fails. A crash in the setup still fails the test.
- In Rust, where the bug is a panic, the test has `#[should_panic(expected = "...")]` with the panic's words.

When a marked test goes red with "fixed", take the mark off and keep the test. To list them: `grep -rn "failsUntilFixed(\|should_panic" --include="*.test.cjs" --include="*.ts" --include="*.rs" --exclude-dir=node_modules --exclude-dir=target .`

## Tests that skip themselves

The terminal's tests that run a real node need the built node, the model program and the small models. Without them they skip and name what they need. On GitHub the Checks workflow skips them, and the API workflow builds everything, runs them and fails if one is skipped.

The test that the server picks the build for newer processors (`apps/api/tests/start-script.test.ts`) needs Linux with AVX2, because `start.sh` reads `/proc/cpuinfo`.

## Graphics cards on GitHub

GitHub's machines have no graphics card. The Model workflow runs the engine's card tests on [llvmpipe](https://docs.mesa3d.org/drivers/llvmpipe.html), a driver that does a card's work on the processor. So a pull request that breaks the card's code turns red, and the bytes have to be the same as the processor's on one more driver.

- **It never counts as proof of a card.** Only a check on the real card does ([the cards proven so far](../packages/model/engine/README.md)), and the public list never shows this one.
- **It can't happen by accident.** The engine leaves such drivers out, unless it is built with `--features pretend-card`. No released program is, and there is no setting for it.
- **stories15M is left out,** because it takes minutes without a card. stories260K runs in full.

On Linux: `sudo apt-get install mesa-vulkan-drivers`, then `npm run model:test:pretend-card`.

## Known flaws in the Rust dependencies

The Advisories workflow compares every `Cargo.lock` in the repo with [RustSec](https://rustsec.org), the public list of known flaws in Rust packages. It runs on each pull request, on each push to `main` or `staging`, and once a day, because a flaw can be published in a package that hasn't changed here. GitHub runs the daily check on `main` only. A new `Cargo.lock` is checked without being listed anywhere.

It fails on any flaw that isn't in [`deny.toml`](../deny.toml), and on packages nobody maintains any more. When it fails:

1. Update the package to the fixed version it names, with `cargo update -p <package>` in the folder of that `Cargo.lock`. If cargo says nothing changed, add `--precise <version>`.
2. If no update is possible, find out whether the flaw can happen here. If it can't, add its number to `deny.toml` with the reason. Every reason has to hold for all the `Cargo.lock` files, since they share the list.

A flaw in that list fails the check again once an update that fixes it fits what the other packages ask for. A package version its author withdrew is only a warning.

To run it yourself, install [cargo-deny](https://github.com/EmbarkStudios/cargo-deny) 0.22.3 and run `npm run advisories:check`.

`apps/chain/node/tests/nested_replies.rs` checks that the node refuses a server's reply nested far too deep, instead of running out of stack.

## The site's pages

The page scripts run in a small fake browser under [`tests/site/`](../tests/site): `parse-html.cjs` reads the real page, `fake-node.cjs` is an element, `selectors.cjs` finds elements and `fake-timers.cjs` runs timers when a test says so. Asking the fake for something it doesn't have is an error, so a page that starts using a new browser feature fails loudly until the fake has it.

`site-links.ts` follows every link in the HTML the way a browser would and reports the ones that lead nowhere. It leaves out links that a page's script makes.

## The images

No test builds a Docker image. [`apps/api/tests/image-layout.ts`](../apps/api/tests/image-layout.ts) copies the files a Dockerfile's last stage names into a temporary folder. The tests then run the Dockerfile's own link step there, and start the programs from it, with stand-ins for what has to be compiled.

## Settlement end to end

`apps/chain/node/tests/settlement_e2e.rs` starts a Solana validator with the settlement program and follows one chain through its life. The order matters, because each part starts from what the one before left:

1. The key that may upgrade the program sets it up, any other key is refused, and setting it up twice changes nothing.
2. The node posts a checkpoint every 5 blocks, and each one matches the node's own block.
3. After a restart, the node replays its blocks and the poster carries on from the program's record. The test waits for a block after the last checkpoint before it stops the node, because the next part needs a tip Solana hasn't seen.
4. A checkpoint with the wrong parent or an old slot is refused, and one with the right parent is taken.
5. With snapshots on, a clean stop leaves one at the last block. The next start runs no block again, and the poster checks Solana's latest checkpoint against the older blocks.

## The bridge end to end

`apps/chain/node/tests/bridge_e2e.ts` starts its own validator and node. It confirms each transaction by asking the chain for its status. The Solana library waits on a websocket instead, which it closes when idle and sometimes doesn't reopen, and then a transaction that landed is reported as timed out. The bridge on Solana is set up against the settlement program's record of that rollup, so settlement comes first.

## The model lane

`packages/lane-client/tests/lane.test.ts` attaches a second client while an answer is being written. A small model can finish before that client joins, so the test asks again until it joins in time, ten times at most.

In `apps/api/operators/sync/tests/work.test.ts`, the node lists one operator's machine and writes nothing itself, so any answer that lands was written by that machine.
