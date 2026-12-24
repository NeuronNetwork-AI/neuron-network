# Neuron Network site

A static site with no framework, no build step and no trackers.

## Design system

Every page follows the brand board, [`docs/brand/neuron-brand-guidelines-v1.png`](../../docs/brand/neuron-brand-guidelines-v1.png), and the 12 laws of UX. Both are written out as rules in [`docs/brand/README.md`](../../docs/brand/README.md). Check new work against that page before it ships.

| File | Holds |
|---|---|
| `tokens.css` | Every brand value: palette (with each color's role), Satoshi and JetBrains Mono, the 4px spacing scale, radii, motion and the 44px touch target. Change brand values here only. |
| `site.css` | What all pages share: base type, the site header and footer, buttons, cards, the copy button. |
| `chrome.js` | Renders the shared header and footer on the subpages, except `terminal/`, which has its own sidebar. The landing page has the same markup inline (keep the two in step). The header ends on the Connect button, and a page that doesn't load `wallet.js` itself gets it from here. |
| `wallet.js` | Finds the Solana wallets in the reader's browser (the Wallet Standard, then `window.solana`) for the pages where a reader signs a message: the live story's questions and characters, reader picks and the profile page. It remembers the wallet a reader connected, by name and address, so the next page connects to it again without asking (`resume`), until they disconnect (`forget`). It also runs the header's Connect button on every page: a click connects a wallet in place, and once one is connected the button shows its address and leads to that reader's profile. A page has one connected wallet (`current`), and the `neuron:wallet` event tells the header and the page's own form when the other one connects or disconnects it. It also builds the link that shares a character's visit (`shareOf`) and sends the two counts below (`count`). |
| `brand/neuron-mark.png` | The neuron mark, lifted from the brand board as-is (never redrawn). Also the source of `favicon.png` and `apple-touch-icon.png`. |
| `shader.js` | The page background: the board's Graphic System (purple-to-pink silk in the hero, contour lines below it), WebGL2. |

## Pages

| Path | What it is |
|---|---|
| `index.html`, `home.css`, `home.js` | The landing page: the entry screen, the claim and the live 3D neuron, the live story (from `/feed`), FIG. 01 (the model's real numbers), the steps, the proof chapter, what's next |
| `neuron.js`, `brand/neuron-points.bin`, `brand/neuron-poster.webp` | The live 3D neuron (drag to spin) and its poster |
| `brand/model-260k.png` | The model's parameters as an image (one pixel each), used inside the zoom; source in `docs/brand/art/` |
| `zoom.js`, `brand/zoom-data.json`, `brand/blocks-points.bin` | The landing and How it works as one pinned, scroll-driven journey: it opens as the hero (the claim beside the neuron; drag to spin, it assembles after Enter and fires on each live line), then turns it once and flies into its cell body, where the nucleus gathers into a spark that bursts outward into a cube of the first story's real blocks on Solana (made of points, from `docs/brand/art/blocks.py`), a block and its transactions, a transaction's face (the model's parameters), and the math itself. The scroll-to-zoom mapping is the `KEY` table in `zoom.js`; the active step and its pointer follow it. Still page with reduced motion or without WebGL2 |
| `docs/how-it-works/` | How it works: how the system fits together, with diagrams and measured numbers, a page of the docs with its own look (it was `architecture/`; Caddy sends the old address here) |
| `docs/what-runs-where/` | What runs where: which model runs where, and the official links and the NEURON contract address, a page of the docs (it was `about/`; Caddy sends the old address here) |
| `docs/roadmap/` | The roadmap, a page of the docs (it was `roadmap/`; Caddy sends the old address here), in plain words: what's done (the first two steps marked as the first milestone, the foundation), the one step being built now and what comes next, in the team's order, with Neuron Network's main network last and the only step with a target date. Every step opens from a one-line summary to the full story. It has its own link in the header. The landing page's strip (`.progress` in `index.html`) is its short form, so the two must name the same steps in the same states |
| `story/` | The live story (it was at `terminal/` until 2026-12-15): the characters, live around the clock from the `terminal` service (`apps/terminal/deploy`, proxied at `/feed`), from `npm run terminal` locally, or a recorded session if neither answers. The shared header, the story at a reading size, and how each line was made behind one switch. Under the story is one bar for taking part: a reader connects a Solana wallet, then makes, changes or sends in a character of their own (while the `terminal` service takes them: `READER_CHARACTERS`, `apps/terminal/deploy/README.md`) or asks the cast a question (`VISITOR_ASKS`). The homepage's main button and the three steps under its live story lead to the bar (`terminal/#character`) while characters are on, and to watching the story when they aren't (`data-when` in `home.css`). |
| `terminal/` | A reader's own terminal (it was at `cli/` until 2026-12-15): the reader types and a model on Neuron Network answers, each reply on chain, through the `terminal` service's `/feed/chat` (`apps/terminal/chat`). Laid out like a chat app, with its own sidebar in place of the shared header and footer: New conversation, Models, Recents (the last 7 conversations, kept in this browser's `localStorage`; one the service has closed is shown from that copy), and the wallet. Each browser tab is its own conversation. A reply's "On chain" opens what happened on chain, in plain steps first and the accounts for builders folded under them. A model kept for NEURON holders asks the wallet to sign in through a window on the page. A link from before the move that asks for the story's `#character` is sent on to `story/#character` |
| `profile/` | A reader's profile, kept by the `terminal` service (`apps/terminal/profile/profiles.cjs`): a display name, their character and where it is, the lines of its latest visits, and counts of visits, questions and lines marked. Without a wallet in the link it is the reader's own, where they connect and set the name; `profile/?wallet=<address>` is that wallet's, for anyone. The character itself is made and sent in on the story page. Open only while readers' characters are on. It's not in the header or the sitemap. |
| `picks/` | Reader picks: a reader connects a wallet, is given ten lines of the live story, marks each one good, not good or not sure, and the wallet signs all ten. Open only while the `terminal` service takes picks (`READER_PICKS`, `apps/terminal/deploy/README.md`); the story page links to it then. It's not in the header or the sitemap. |
| `models/` | Models: the models of the team's list that are live on the chain, each with its name, its line, how many lending machines asked the node for work for it in the last five minutes (never which machines), and links to try it on the Terminal page and to use it in an app (`docs/ask-a-model.html`). Reads `/feed/models` from the `terminal` service, which answers only where readers' terminals are open (`READER_TERMINAL`). It's in the header, the footer and the sitemap. |
| `operators/` | Operators: who runs a copy of the chain (`neuron-node follow`, `apps/chain/README.md`), since when, and whether each one's last signed report is the same as the chain's block. Reads `/feed/operators/list` from the `terminal` service, which answers only while it collects reports (`OPERATORS`, `apps/terminal/deploy/README.md`); under the list, what a report shows and doesn't, and the command to run one. It's not in the header, the footer or the sitemap. |
| `docs/` | The docs: `docs.js` builds the sidebar, "on this page", previous / next and copy buttons, for the flat pages (`docs/quickstart.html`) and the pages in folders of their own (`docs/roadmap/`) alike |
| `explorer/` | The block explorer: opens on Neuron Network through the terminal's read-only `/rpc` (activity per block, the line being written, the cast, the latest lines and blocks, and how the latest line was written), and falls back to devnet if it's down; `?network=devnet` shows the language model on Solana devnet; "Other…" reads a local node, a validator or any RPC. Detail pages lead with a plain summary and fold the technical detail |
| `fonts/` | JetBrains Mono, self-hosted (OFL) |

**While a page waits for the live server** it looks the same everywhere (`.wait`, `.sk` and `.again` in `site.css`): the page's own layout at once, grey blocks where content will go, and one line with a pulsing dot saying what is on its way. No page waits for good. Every request has a limit, 10 seconds for most reads, 20 for a signed message and 60 for a check-up, and then the page says so and offers to try again. The story plays its recording after 8 seconds instead, and the explorer opens Solana devnet when nobody had picked Neuron Network.

**Counting, from the request log alone:** the site has no analytics script and sets no cookie. Railway's request log keeps each request's path (not what follows a `?`), so two kinds of address exist only to be counted (`apps/site/deploy/Caddyfile`). `/go/<tag>` leads to the home page and `/go/<tag>/<page>/` to that page (`/go/x`, `/go/hn/terminal/`): a link posted somewhere carries the tag of where it was posted. `/hit/wallet` and `/hit/share` answer with nothing: `wallet.js` asks for one when a reader connects a wallet and for the other when they share their character's visit. Neither carries a wallet address.

**Fonts and requests:** Satoshi, the brand typeface, loads from Fontshare (its foundry's CDN), so pages make requests to `api.fontshare.com` and `cdn.fontshare.com`. Self-hosting it would need a license check for redistributing the files. Everything else is local, apart from the proof links to Solana Explorer.

**Logo:** the mark is a raster lifted from the brand board (215×202, plenty for the 24–30px it's shown at). If a vector master exists, drop it in as `brand/neuron-mark.svg` and point the `<img class="brand__mark">` tags and `chrome.js` at it.

## The hero neuron

`neuron.js` draws `brand/neuron-points.bin` live in WebGL2 on the entry screen (with its network and callouts). In the landing itself the same neuron is drawn by `zoom.js`, as the first frame of the journey. The file holds about 73,000 points that Blender scattered over an anatomical neuron (soma and nucleus, spiny dendrites, a myelinated axon, boutons), each with its surface normal, a signal coordinate (branch tips, cell body, axon end) and its part:

```bash
blender -b -P docs/brand/art/neuron.py -- apps/site/brand/neuron-points.bin 76000
```

Drag to spin, click to fire; it pulses on each line of the live story (`neuron:fire` from `home.js`). It renders in a half-float buffer with a three-level bloom and ACES tone mapping (falling back to direct drawing without `EXT_color_buffer_float`). It assembles from a swirling cloud when it first draws (the hero waits for `intro:leave`, so it assembles after Enter). It starts with the first 3,000 points to arrive and grows with the download: the points in the file are shuffled, so any first part of it is the whole cell, only thinner. Both viewers share one download (`window.NeuronPoints` in `neuron.js`), phones ask for the first half of it, and a download that is cut off picks up where it stopped. With the network on, each `neuron:fire` (its `detail.word` is the line's last word) fires a neighbour, sends a comet of sparks to this cell's branch tips, and fires this cell; the word shows at the "Out" callout when the pulse arrives. The poster shows only where WebGL2 can't draw or the points never arrive (`.no-gl`), or without JavaScript. Per canvas: `data-neuron-network` adds the dim neighbour cells, `data-neuron-callouts` the three labels (not on phones), `data-neuron-scale` and `data-neuron-center-y` frame it. Points add up, so keep the per-point brightness low (about 0.06 plus 0.16 at the outline) or dense parts flood to white. `brand/neuron-poster.webp` is a transparent capture of the viewer at 1400 px.

## Preview

```bash
npm run site        # serves apps/site/ at http://localhost:4173
```

Or open `apps/site/index.html` directly in a browser.

## Deploy

Any static host works. Point it at the `apps/site/` folder:

- **Vercel:** set the root directory to `apps/site`, with no build command.
- **Netlify:** set the publish directory to `apps/site`.
- **Cloudflare Pages:** set the build output directory to `apps/site`.

## Connect the waitlist

The "Follow the build" form (`#follow`) POSTs JSON `{ email, role, source }` to the URL in `data-endpoint` on the `<form data-waitlist>` element in `index.html`. Any form service that accepts JSON works: Formspree, Basin, Getform, or your own endpoint.

```html
<form class="form" data-waitlist data-endpoint="https://formspree.io/f/your-id" novalidate>
```

Until `data-endpoint` is set, the card shows no form: it links to the project on X and to the live story. Once it's set, `home.js` shows the form instead. It never pretends a sign-up worked.

## Content notes

- **The page leads with the story:** Neuron Network, a decentralized network for verifiable, private AI on Solana, live on testnet, with its own LLM at the end of the roadmap. The chain is built to run large language models; the models running today are "a language model", never an LLM. Private questions are rolling out, so never say a question is private today. "Runs entirely on Solana" is said only of the small model (about 260,000 parameters). Its weights are in a Solana account, a Solana program computes every token, and anyone can replay it. The live story's model runs on Neuron Network, so never say that one runs on Solana.
- **"First" is a claim people will check.** `chatslm-io/solana-language-model` reported a tiny model run on a local validator (see `docs/planning/03-llm-on-solana.md`). The defensible version is a complete model with nothing off chain, on mainnet.
- **Where it runs:** the plain-bytecode build is on Solana's main network since 2026-12-15 (program `BfH35VV5…3yMt`, model `HR7EHFd9…nxd8b`, first story session `FXKxzetR…agkx`) and on devnet (same program address, model `CutfHeMx…JQs7S`, first story session `4pRrT19F…SK1`), all linked from the "Check it yourself" section, `#proof`.
- **Numbers and where they come from:**
  - **2.85 transactions per token** on Solana: the deployed build over a full 255-token story. It budgets each step with an estimate because devnet and mainnet don't expose the remaining-compute syscall.
  - **0.25 transactions per token** on the rollup, about 145 tokens in a full block, with the `sol_infer` attention and classifier syscalls: `apps/chain/sequencer/tests/llm.rs` on 2026-11-21. Whole layers moved to native code a day later, and the same test now gives 0.02.
  - **114 of 255 tokens** the same as the float model: `npm run model -- compare`.
  - **8 Steps to write a token, about 7 to read one** (SmolLM2-360M on the live chain): counted from ten live lines on 2026-12-17.
  - **The hero console** replays two measured runs at real speed. Rollup: `npm run model:live -- --greedy` wrote 251 tokens in 0.68 s across 2 blocks. Solana: `run-chain.cjs --greedy` on `solana-test-validator` wrote 123 tokens in 14.1 s across 31 blocks. The text is the model's real output. If a speed changes, re-measure and update `RUNS` in `home.js`.
- **Progress section:** "Done" means built, tested and (for devnet) verified on chain. Update it as milestones land.
- The page names the token only in its FAQ and its footer, each time with the contract address.
