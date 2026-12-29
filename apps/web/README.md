# Neuron Network site, in React

The pages of [apps/site](../site/README.md) in TypeScript, React and [Vite Plus](https://viteplus.dev). They do what the old pages do, with a new design. The site's image ([deploy/site/Dockerfile](../../deploy/site/Dockerfile)) builds them, so a deploy of `site` puts them live.

A build is the whole site. The pages come from `src/`. Everything that isn't a page, such as pictures and the model's data, is taken from `apps/site` as it is.

## Commands

Run them in this folder, with Node 22.18 or later.

| Command | What it does |
|---|---|
| `npm ci` | Installs what the site needs |
| `npm run dev` | Serves the site at `http://127.0.0.1:4173`. The server behind it is looked for at `127.0.0.1:4174`, which only answers pages on port 4173 |
| `npm run check` | Formatting, types and the code rules below |
| `npm test` | The tests |

## Where things are

| Folder | What's in it |
|---|---|
| `src/<page>/` | One page: `index.html` (its title, description and address), `main.tsx` (opens it), its components, its logic and their tests |
| `src/chrome/` | The header, the footer and the copy button |
| `src/wallet/` | The reader's wallet: finding, connecting and remembering it, and the Connect button |
| `src/server/` | Calls to the server behind the site, and the line that says it is restarting |
| `src/page/` | What every page needs: opening it, its frame, the services it is handed |
| `src/character/`, `src/words/`, `src/bytes/`, `src/idl/` | Small things more than one page uses: a reader's character, counted words, base58, and the names in a program's description |
| `src/state/`, `src/timers/` | A value many components follow, each redrawn only when its own part changes, and timers that stop together when a page closes |
| `src/styles/` | The brand's values and the styles every page shares, in the order `index.css` lists them |
| `src/testing/` | Fakes the tests share |
| `build/` | Writing each page's content into its HTML, what search engines and AI assistants read, the font, and serving the pages while you work |
| `rules/` | The checks for comments, for the length of pages and styles, and for values that aren't tokens |

## How a page works

`npm run build` draws each page once and writes the result into its HTML, so a page has its words before any script runs and search engines can read it. React then takes over that HTML in the browser. The first drawing has to be the same in both places. Anything only the browser knows (the wallet, the date, the address bar, the screen) is therefore read in an effect or through `useSyncExternalStore`, never while drawing.

### What a build adds

- **Pinned scripts.** Each page under `/private/` lists the SHA-256 of every script it can load, so its own SHA-256 covers all its code. [How a page is checked](../../packages/private-question/page/README.md).
- **The font.** Satoshi's licence allows a site to serve the files itself and doesn't allow them in a repo, so a build downloads the untouched files from Fontshare into `dist/assets`. If Fontshare can't be reached, the build says so and the pages load the font from Fontshare's server, which is slower. `npm run dev` always does that. Until the font arrives, text is drawn in Arial or Roboto stretched to the same size (`type.css`), so nothing moves.
- **Styles.** Each page carries its styles in its HTML, so its first drawing waits for one file only.
- **For search engines.** Facts about each page (`structuredData.ts`), taken from the page itself, including the homepage's questions. `listedPages.test.ts` fails when a page has no address, title or description of the right length, or is missing from `sitemap.xml` or `llms.txt`. A page with `noindex` is left out.
- **For AI assistants.** A Markdown copy of each docs page beside it, and all of them in `llms-full.txt`. Nothing is written by hand: they come from the built pages.

The picture shown when a link is shared is `apps/site/brand/share-card.jpg`, a screenshot of the homepage at 1200 by 630. Retake it when the hero changes.

A page is handed its services by `openPage` and reads them with `useServices()`:

- `server` calls the server. It knows its address and gives up after a time limit. While a call to `/feed`, `/rpc` or `/sync` is slow, or the server says it is restarting, the page shows "Updating, back in a moment". Pages never call `fetch` for these themselves, or that line would miss the call.
- `wallet` is the reader's one connected wallet, shared by the header and the page. `useWallet()` follows it.

The Connect button shows a returning reader's address before React starts, through a small script beside it. Without it, the button would say "Connect" for a moment on every page.

## Code rules

`npm run check` fails on the ones marked with a star.

- No comments, in code, styles or pages*. Say it in a name, or here.
- At most 150 lines in a file and 300 in a test, not counting blank ones*. A file near the limit is a sign to look for a second job in it, and it is split where the jobs meet.
- A function does one thing. Look again at one over 15 lines. The check stops at 30, or 60 where it draws a page*.
- At most 5 inputs to a function and 3 levels of nesting*.
- No colour, spacing, text size, corner or screen size outside `src/styles/tokens/`*.
- No `any`, no `!`, and no import cycles*. `as` only for `as const`.
- Data from outside (the server, storage, a wallet, the address bar) starts as `unknown` and is turned into a narrow type where it arrives.
- Deciding is a plain function in a `.ts` file, tested by calling it. A component only draws.
- A result that can go several ways is a union with a `kind`, never flags beside optional fields.
- Nothing is added for later: no option, wrapper or layer without two uses today.

## Tests

A test uses the page as a reader does, and finds things by their role, label or words, never by class. It writes the expected answer out by hand. Before a new test counts, break the line it guards and see it fail. Only the edges are faked: `fetch`, the clock and wallets.

## Design

[DESIGN.md](DESIGN.md) says how the site looks and why. Every size, colour, corner and screen size comes from `src/styles/tokens/`:

| File | What's in it |
|---|---|
| `color.css` | The brand's colours, their soft and line versions, and the characters' colours |
| `type.css` | Typefaces, text sizes, line heights and letter spacing |
| `space.css` | Spacing, page margins, corners, control heights and timings |
| `media.css` | The named screen sizes, such as `--phone` and `--from-laptop` |

A style writes `var(--space-4)` or `@media (--phone)`, never `16px` or a width. `npm run check` refuses a raw value anywhere else. A stylesheet that a component imports itself starts with an `@import` of `media.css`, because screen names are worked out one stylesheet at a time. A script that needs a screen size takes it from `src/page/screens.ts`, which has to match `media.css`.

### A docs page

`src/docs/concepts/` is the example. `DocsFrame` draws the menu, "On this page" and the links to the pages before and after. The page hands it its address and its list of sections, and the same list gives each `Heading` its id, so the two can't disagree. Other pages link to those ids, so they stay as they are.

- A code block is a `CodeBlock`, which brings its copy button.
- A table is a `DocsTable`. It can be scrolled with the keyboard when it is wider than the screen, and on a phone each row stacks under its first cell.
- A wide figure is a `SwipeBox`, which also tells phone readers there is more to see.

### The homepage

Its moving drawings (the backdrop, the neuron and the zoom) run outside React, in `src/home/`. React hands each one its canvas and stops it when the page closes. They get the clock, frames, randomness and downloads from `environment.ts`, so the tests can step them by hand. The neuron's points are downloaded once and shared by the neuron and the zoom.

## Private questions

`/private/` says that private questions are rolling out, and has nothing to type in. No page links to it, and search engines are told to leave it out. Everything it needs to ask one is there ([#107](https://github.com/NeuronNetwork-AI/neuron-network/issues/107)), for a trial with made-up questions:

1. Start a server with [`PRIVATE_QUESTIONS`](../api/private-questions/README.md#open-it) and at least two machines.
2. Open the page with the same list of machines: `VITE_PRIVATE_TRIAL="$(cat machines.jsonl)" npm run dev`

- **Never build the site people use with a trial's list.** The machines of a trial aren't sealed, so whoever runs them can read the questions. The page says so.
- The question is locked on the reader's device. Nothing is written to it unless the reader saves something: closing the tab, or "Forget it now", forgets the conversation.
- A checked answer can be saved to a file, with the words or without. `/private/receipt/` opens such a file on the reader's device and says whether the two machines named in it signed it ([#109](https://github.com/NeuronNetwork-AI/neuron-network/issues/109)). It can't say yet whether those are approved machines, and tells the reader so.
- Somebody can close the page while a question waits, and get the answer within a day. The browser keeps that one question locked, with a key pages can use but not read out, and deletes both when the question is over. The page offers the answer without showing the question. **This doesn't protect it from somebody else using the same browser.** A question that another open tab waits for isn't offered, and of several left behind, one is offered at each visit.
- The conversation can be kept in [a file locked with a passphrase](../../packages/private-question/keep/README.md), and opened on the page later to read it or go on.
- An answer shows as it is written, and is called checked only after both machines signed it. If they don't, it is taken off the page.
- The code that locks a question is about 150 KB, and loads with the first question.
- The libraries it needs are in this folder's `package.json` too, with the same versions as in the root's. `vite.config.ts` and `tsconfig.json` point to them, because the site is built without the root's.

Still to do: the approved machines from Solana instead of a list, two forwarders, so the site doesn't see who asks, and getting an answer back after the page was closed.

## Not yet

- Every page has moved, but `apps/site` still supplies the pictures and data, and keeps its old pages as the way back. They can go once this folder has run on neuronnetwork.dev without trouble. Until then, a change made there also has to be made here.
- `src/docs/programs/programs.ts` says which programs are on devnet, and so does `scripts/gen-program-reference.mts` for the old page. Change both until the old page goes.
- The wallet check-up's server uses two of the old site's files, `checkup/detect.js` and `checkup/fix.js`. They need a home of their own before `apps/site` can go. `src/checkup/sameAsOld.test.ts` also reads them, to hold the new transaction code to the old one.
