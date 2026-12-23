# Neuron Network site, in React

The pages of [apps/site](../site/README.md), moving one at a time to TypeScript, React and [Vite Plus](https://viteplus.dev). A moved page looks and works as it did before. neuronnetwork.dev still runs `apps/site`: nothing here is live.

A build is always a whole site. Pages that have moved come from `src/`, and everything else, pictures and fonts included, is taken from `apps/site` as it is.

## Commands

Run them in this folder, with Node 22.18 or later.

| Command | What it does |
|---|---|
| `npm ci` | Installs what the site needs |
| `npm run dev` | Serves the site at `http://127.0.0.1:4173`. The server behind it is looked for at `127.0.0.1:4174`, which only answers pages on port 4173 |
| `npm run check` | Formatting, types and the code rules below |
| `npm test` | The tests |
| `npm run compare` | Builds, then holds every moved page against the old one. `npm run compare models` does one page. Needs Chrome |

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
| `build/` | Writing each page's content into its HTML, and serving pages that haven't moved |
| `rules/` | The checks for comments and for the length of pages and styles |
| `compare/` | The comparison with the old pages. `scenarios/` has one file for each moved page |

## How a page works

`npm run build` draws each page once and writes the result into its HTML, so a page has its words before any script runs and search engines can read it. React then takes over that HTML in the browser. The first drawing has to be the same in both places. Anything only the browser knows (the wallet, the date, the address bar, the screen) is therefore read in an effect or through `useSyncExternalStore`, never while drawing.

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
- No `any`, no `!`, and no import cycles*. `as` only for `as const`.
- Data from outside (the server, storage, a wallet, the address bar) starts as `unknown` and is turned into a narrow type where it arrives.
- Deciding is a plain function in a `.ts` file, tested by calling it. A component only draws.
- A result that can go several ways is a union with a `kind`, never flags beside optional fields.
- Nothing is added for later: no option, wrapper or layer without two uses today.

## Tests

A test uses the page as a reader does, and finds things by their role, label or words, never by class. It writes the expected answer out by hand. Before a new test counts, break the line it guards and see it fail. Only the edges are faked: `fetch`, the clock and wallets.

## Moving a page

1. Read the old page's HTML, styles and script, and its tests in `tests/site/`. `src/models/` is the example to follow.
2. Write the scenarios in `compare/scenarios/<page>.ts`: every state a reader can see, with loading, empty, failed and signed in among them.
3. Move the styles without their comments, keeping class names and the order of the rules. A style file with several jobs becomes several, imported in the old order.
4. Write the page. Look in `src/` for what already does the job. Links and pictures start from `/`.
5. Move each old test, or write down why one no longer applies. Add tests for what had none.
6. `npm run check`, `npm test` and `npm run compare <page>` all pass.

The comparison opens both pages at four widths and compares every pixel, and the page's text, links, labels and roles. Up to 100 pixels, or 1 in 10,000, may differ in how text is smoothed, because React splits a line of text in other places. Pixels off by at most 2 shades of 255, which Chrome leaves on rounded corners, may be 1 in 1,000. `compare/pictures/` keeps both pictures. A page over 8,000 pixels tall is photographed in parts, because Chrome can't be relied on for one taller picture. A page that differs is looked at once more, and the output says so when only the second look matched. A scenario with `drawsWithoutGpu` has its page painted without the graphics card, which otherwise shades the homepage's gradients 1 or 2 levels differently from one run to the next, even between two copies of the old page.

The old page stays in `apps/site` until this folder is what goes live, so a change made there in the meantime also has to be made here.

### A docs page

`src/docs/concepts/` is the example. `DocsFrame` draws the menu, "On this page" and the links to the pages before and after. The page hands it its address and its list of sections, and the same list gives each `Heading` its id, so the two can't disagree. Other pages link to those ids, so they stay as they are.

- A code block is a `CodeBlock`, which brings its copy button.
- A table is a `Scroller`, so it can be scrolled with the keyboard when it is wider than the screen.
- A wide figure is a `SwipeBox`, which also tells phone readers there is more to see.

### The homepage

Its moving drawings (the backdrop, the neuron, the zoom and the bands) run outside React, in `src/home/`. React hands each one its canvas and stops it when the page closes. They get the clock, frames, randomness and downloads from `environment.ts`, so the comparison and the tests can step them by hand. The neuron's points are downloaded once and shared by the neuron and the zoom.

## Not yet

- The homepage, Models, the live story, the chat, Reader picks, Operators, the wallet check-up, a reader's profile, the 404 page and all the docs pages have moved. The explorer is the old one. Its reading and decoding is written (`src/explorer/`) and waits for its screens.
- `src/docs/programs/programs.ts` says which programs are on devnet, and so does `scripts/gen-program-reference.cjs` for the old page. Change both until the old page goes.
- The site's Dockerfile still copies `apps/site`. Going live needs a build step there.
- The wallet check-up's server uses two of the old site's files, `checkup/detect.js` and `checkup/fix.js`. They need a home of their own before `apps/site` can go. `src/checkup/sameAsOld.test.ts` also reads them, to hold the new transaction code to the old one.
