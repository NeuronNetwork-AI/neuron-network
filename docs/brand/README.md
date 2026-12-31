# Neuron Network design rules

The site is where people watch Neuron Network's models write and check what they wrote, so every page looks and behaves as one product. Two sources decide how:

1. **The brand board**, [`neuron-brand-guidelines-v1.png`](neuron-brand-guidelines-v1.png): logo, palette, type, graphics, icons.
2. **The 12 laws of UX**, written below as concrete rules for this site.

Every page of the site follows both. Brand values live in one file, [`apps/site/tokens.css`](../../apps/site/tokens.css). Shared parts (header, footer, buttons, cards) live in [`apps/site/site.css`](../../apps/site/site.css) and [`apps/site/chrome.js`](../../apps/site/chrome.js). Run through the checklist at the end before shipping a change.

This page describes the older pages in `apps/site`. The pages in `apps/web`, which the site's image builds, keep the palette, type and logo below, and [their own design rules](../../apps/web/DESIGN.md) replace the rest.

## Brand board, as implemented

**Logo**
- The neuron mark in Neuron Pink, beside "Neuron Network" in Satoshi Bold (the horizontal lockup).
- The mark is [`apps/site/brand/neuron-mark.png`](../../apps/site/brand/neuron-mark.png), lifted from the board without redrawing.
- Never change its shape or proportions, recolor it outside the approved variations, add glow, shadow or 3D, or put it on a low-contrast background.
- Keep clear space around it. Minimum digital size: 24px.

**Palette.** Every color has one job.

| Color | Hex | Role on the site |
|---|---|---|
| Neuron Pink | `#E88CCB` | Primary: the brand, the one filled button per view, links, focus, Solana |
| Solana Purple | `#9945FF` | Secondary: hover borders, shading in the background graphic |
| Solana Green | `#14F195` | Accent: the Neuron rollup, done, verified, live, success |
| Launch Orange | `#FF5A3C` | Action: what's happening now, errors |
| Bone | `#FAF7F2` | Text |
| Deep Black | `#0B0A0F` | Background |
| Core Gradient | purple → pink → orange → green | Marketing, at most once per page (the top rule of the landing page's live story panel) |

Derived neutrals (card surface `#121016`, border `#2A2230`, secondary text `#ABA5AD`, faint text `#78717B`) come from Bone and Deep Black. No other colors are used.

**Type**
- Satoshi in Bold, Medium, Regular and Light.
- JetBrains Mono for code, addresses and measured numbers.

**Graphic system**
- The organic pink-and-purple forms and the thin contour lines.
- `apps/site/shader.js` draws both: silk in the hero, contour lines behind the reading sections.

**Hero art and figures**
- **The 3D neuron** on the landing page is an illustration, not the logo: an anatomically credible multipolar neuron in the mark's layout (dendrites radiating around the cell body, the axon curving to the lower right), made of about 73,000 glowing points. It has a star-shaped soma with a nucleus, dendrites that taper and branch into fine spiny tips, an axon with myelin sheaths and nodes of Ranvier, and terminal boutons. Blender grows it and scatters the points with their surface normals and a signal coordinate ([`art/neuron.py`](art/neuron.py): `blender -b -P docs/brand/art/neuron.py -- apps/site/brand/neuron-points.bin 76000`). `apps/site/neuron.js` draws it live with a film-style pipeline: the points add up in a high-range buffer, then a three-level bloom and filmic tone mapping give soft glow that rolls off instead of clipping. Outlines glow (side-on surfaces are brightest), a key light from the upper left models the volume, colour follows the signal path, depth of field softens the near and far sides, and dust drifts around it. Drag to spin, click to fire. It assembles itself from a swirling cloud of points when it first appears (the cell body first, then out to the branch tips and down the axon). On the entry screen it sits among four dim, out-of-focus neighbours (a network): for each line of the live story a neighbour fires, a comet of light crosses to this cell's branch tips, and then this cell fires; when the pulse reaches the terminals, "Out" shows the last word of that line. Three instrument callouts that tie it to the product: "In · the story so far" at the branch tips, "The math · on chain" at the cell body, "Out · the next word" at the terminals. An action potential runs through it on each line of the live story. The poster (`brand/neuron-poster.webp`, transparent) is a capture of the viewer itself. The mark itself stays flat everywhere it's the logo.
- **The landing and How it works are one journey** (`apps/site/zoom.js`, data in `apps/site/brand/zoom-data.json`). It opens as the hero: the claim on the left, the neuron on the right. Scrolling turns the neuron once and flies the camera into its cell body. There the nucleus streams into a single spark at its centre, and the spark bursts outward into the cube, inner blocks first, each block's outline appearing as its own particles land: Blender builds the 140 blocks out of the neuron's own material ([`art/blocks.py`](art/blocks.py): `blender -b -P docs/brand/art/blocks.py -- apps/site/brand/blocks-points.bin 330`, 46,200 points on bevelled boxes in the zoom's lattice). From there: the 140 real blocks that hold the first story on Solana's test network, stacked as a cube and confirming; one block, with the model's two transactions among everyone else's; one transaction's face, the model's numbers; and the numbers themselves, where the word "Once" from the word table times a column of the first layer's weights adds up to −3,104. Every value is real: the blocks from Solana (`getSignaturesForAddress` on the first story's session), the numbers from `stories260K.nllm`.
- **The steps follow the scene.** The step being shown is the one on screen; it fades and slides with the scroll, timed to the moment its picture appears, and a numbered pointer arcs out from its label to the part of the scene it describes (the nucleus, the chain, the block and its transactions, the numbers, the lit column), fixed to it as the camera moves.
- **Pacing is measured, not guessed.** The journey is recorded in real time at a steady scroll and checked frame by frame; scroll is shared out so the picture changes at an even pace, with holds on the landing and the math and nowhere else. Keep these checks when changing it: no blown-out pixels, no single-frame jumps, a steady 60 frames a second.
- **FIG. 01** draws the model on Solana from its real numbers, one dot each ([`art/model-atlas.py`](art/model-atlas.py) builds `apps/site/brand/model-260k.png` from `stories260K.nllm`). Every number on it is the model's own.
- **Instrument-style labels** (small JetBrains Mono capitals, spaced 0.12em) name figures and sections: "Fig. 01 — The model on Solana", "02 — Proof".
- **The proof chapter** is the one full-bleed Neuron Pink section, with Deep Black text.

**Icons**
- Lucide-style line icons: 24px grid, 1.75–2px stroke, round caps.
- Each icon sits in a bordered 44px tile.

**Surfaces**
- Flat cards on Deep Black, one thin border, radii of 8, 12 or 16px. Buttons use 12px.
- No drop shadows or glows.

## The 12 laws of UX, as rules for this site

### 1. Hick's law: more choices, slower decisions
- The main nav has eight links and one action, the same on every page.
- Each screen has one main action. Everything else is secondary.
- Long content is disclosed progressively: FAQ accordions, the docs menu folded on phones, the explorer's endpoint panel hidden until asked for.
- Forms ask for what they need and nothing more. The follow form is one email plus an optional role.

### 2. Fitts's law: big, close targets are faster to hit
- Every control is at least 44px tall on touch screens (`--target`).
- Small buttons, the copy button and segmented controls grow under `@media (pointer: coarse)`.
- Lists of links are full-row targets: docs sidebar, mobile menu, footer links.
- The primary action sits next to the thing it acts on.

### 3. Jakob's law: people expect your site to work like the sites they know
- The logo sits top-left and goes home, with the nav top-right and a menu button under 900px.
- The header is sticky and the same on every page (`chrome.js`). So is the footer.
- Docs use the familiar layout: sections on the left, "on this page" on the right, previous and next at the end, copy buttons on code.
- Accordions use +/− and external links show ↗.

### 4. Miller's law: people hold about seven chunks at once
- Groups stay at seven or fewer: 3 proof items, 5 steps in How it works, docs sidebar groups of 1–4.
- Long values are chunked: addresses and hashes show their first and last characters (`BfH35VV5…3yMt`), with the full value one click away.

### 5. Law of Prägnanz: people read the simplest form
- One card style, one border, one radius scale, one icon style.
- Diagrams are boxes and labeled arrows, nothing more.
- Decoration that carries no meaning is removed.

### 6. Von Restorff effect: the thing that differs is remembered
- One filled pink button per view. The header's Connect button is outlined everywhere, so the page's own main action stands out.
- Orange is reserved for "now" and for errors, and the Core Gradient appears once.
- If everything is highlighted, nothing is.

### 7. Tesler's law: complexity has to live somewhere, so the site carries it
- The live story plays by itself, so no setup is needed to see the model write.
- Code blocks have copy buttons.
- The explorer opens on Neuron Network, on the live characters: activity block by block, the line being written, each line with the prompt that started it, and how the latest line was written. Solana devnet, with the language model's own transactions, is one button away and the fallback when the live chain is down. Every detail page opens with one plain sentence saying what happened, and folds the technical detail underneath. Search works out whether input is a block number, a signature or an address.
- Chain jargon is explained in plain words where it first appears.
- The landing page is written for someone new to crypto and AI. It says "words", not "tokens" (a newcomer reads "token" as a coin), and it carries no diagrams of model internals, no compute units, syscalls or commands. The one picture of the model is FIG. 01, its real numbers as dots with a plain caption and no technical labels. Each plain section links one step down to its technical version in the docs, where the full detail lives.

### 8. Peak-end rule: people judge an experience by its peak and its end
- The peak is watching the model write (the live story and the terminal). It must start at once and run smoothly.
- Every page ends on a clear next step: the follow card near the end of the landing page, previous and next in the docs, the shared footer everywhere.
- No page ends on an error. While the sign-up form has no endpoint, the follow card offers the X account and the live story in its place.

### 9. Serial position effect: first and last are remembered best
- Nav order is Live story, Terminal, Models, Explorer, Operators, Check-up, Docs, Roadmap, with the Connect button last.
- Sections open with the claim and close with the action.
- The FAQ opens with "What is Solana?", the question a newcomer needs answered first. The landing page closes on proof ("Check it yourself": the model, the program, the first story), then the follow card, then the questions.

### 10. Doherty threshold: responses under 400ms keep people engaged
- Hover and press feedback lands within `--fast` (160ms).
- Anything that waits on the network shows its state at once: the explorer's "Loading…", the terminal's "connecting", the form's "Joining…".
- No layout shift: images carry width and height, the header placeholder reserves its height, and fonts use `font-display: swap`.
- The background shader steps its resolution down instead of dropping frames.

### 11. Aesthetic-usability effect: people trust and forgive what looks good
- One brand on every page, from `tokens.css`.
- The real logo, Satoshi plus JetBrains Mono, and the board palette, and nothing else.
- No page is left on an older style.

### 12. Postel's law: be liberal in what you accept, strict in what you give back
- Inputs forgive: emails are trimmed, with no autocapitalize or spellcheck.
- The explorer search accepts a pasted Solana Explorer or Solscan link, a slot with separators, or a value in quotes.
- Output is strict: measured numbers are the same on every page, with one format for addresses and one for times.

## Checklist for any change

- [ ] Colors, sizes and radii come from `tokens.css`. There are no new hex values in page stylesheets.
- [ ] One filled pink button per view. Orange is for "now" or errors. The Core Gradient appears at most once.
- [ ] Controls are 44px on touch, and link lists are full-row targets.
- [ ] Header and footer come from the shared markup (`chrome.js`, or the landing page's inline copy kept in step).
- [ ] Groups have seven items or fewer, and long values are shortened with ….
- [ ] Network-bound parts show a state immediately, and nothing shifts as it loads.
- [ ] The page ends on a next step, not a dead end or an error.
- [ ] Inputs trim and accept common pasted forms.
- [ ] Numbers match the other pages (the source of truth is the measured runs listed in `apps/site/README.md`).
- [ ] The logo is the approved mark, at 24px or more, with clear space and no effects.
