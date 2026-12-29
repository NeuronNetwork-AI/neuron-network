# Design

How the pages in this folder look, and why. The palette, typefaces and logo come from the [brand rules](../../docs/brand/README.md). Where those rules describe the look of the old site (instrument labels, moving bands, arrows on links), this file is the one to follow here.

## Brief

- Who it's for: people new to crypto and AI, and developers who want to check the claims.
- The job of the site: show a language model running on a chain, and let people watch it, ask it and verify it.
- Order of design: phone first, then a small laptop (1280 by 600), then anything wider.

## Type

- Satoshi for everything people read. JetBrains Mono only for code, addresses and measured numbers.
- Body text is 16 to 18px with a line height of 1.55 to 1.6, and lines stop at about 65 characters.
- Sizes grow with the screen and stop at 1440px. One size, `--text-hero`, is for the homepage's headline only.
- Labels are written like sentences, in `.caption`. No small capitals and no spaced-out letters.

## Colour

- Pink is for links, focus and small marks. Buttons are see-through: the main one is a pane of light (`--color-glass`) that brightens under the pointer, and the others are an outline that fills the same way. The Explore and wallet menus are frosted (`--color-glass-panel`).
- Links have no underline. Colour and a heavier weight set them apart from the text around them.
- Green is for live and done. Orange is for "now" and errors.
- Most of a page is background, surface and the text greys.
- Text on pink uses `--color-on-primary`, never grey.

## Space, corners and depth

- Space between groups is clearly larger than space inside one. Sections are `--section` apart.
- Corners go from 4 to 24px. Something inside a card has a smaller corner than the card.
- A card is for a repeated or separate thing. It is a pane of clear glass: a light fill that fades towards the bottom (`--pane-light`), a soft edge and a slight blur, so the dust shows through. A list of pages to read next is plain rows, not cards. A note is a tinted block, never a stripe down its side.

## Layout

- Content is at most 1200px wide and starts at the same left edge as the header. `.page` gives a page that edge. `.page--column` keeps its panels to one readable column. The check-up has its form beside the title and the explanation in two columns under them. `.page--aside` puts the explanation beside the task on a wide screen and under it on a smaller one.
- A page opens with its title and its action near the top. No full-height opening screens except the homepage.
- Rows in a menu have a gap between them, so a pointed-at row never touches the open one.
- No card inside a card.
- On a phone: one column, controls at least 44px tall, nothing scrolls sideways except code and diagrams.
- Docs tables stack on a phone: the first cell is the title and the rest are labelled lines under it.
- Long reference lists are folded, so the page is a list of names to open.
- The live story and the chat fill the screen. On a phone the story shows only the names of the cast above the lines, and "Meet the cast" opens the rest.

## Menu

- The header holds Terminal, Explore, Docs, Roadmap and "Connect wallet". Every other page is under Explore, with one line saying what it is.
- Explore opens under the mouse, at a tap or from the keyboard. On a phone the whole menu is one list.
- What is live is said in plain text with a still dot (`.live-mark`), never in a pill.

## Signature

Dust. On the homepage a field of grains gathers into a neuron, and the same grains take a new shape for each step of "How it works": the model, the chain, a block, a step, the sum. There is one field behind both, so two neurons never sit near each other. The neuron follows a real pyramidal cell: five branches at the base, one thick trunk with side branches and a tuft, and a thin axon. Branches curve and never bend sharply, share their thickness at each fork, and fade out at the tips. A thread of the same dust runs under the live story, and light travels along it each time a line ends.

Behind every page, fine dust drifts slowly in the dark (`dust/backdrop`). It stays faint enough to read over, and it is the only thing that sits behind text everywhere.

In the terminal the dust gathers into a slowly turning ball while the model thinks, streams across the screen while it writes, and falls away when the answer is done. Nothing else on the site is decoration, and nothing follows the mouse.

The roadmap is one line down the page. Done is green, now glows orange, next is hollow, and the line ends at "Our LLM", a heading like the others with no box. The dust draws every step: a chain, an open book, a padlock, a graphics card, a globe, and the neuron for our LLM, one drawing per step (`dust/shapes/icons`). They are drawn in the same thin lines of light, with one bright part each. On a wide screen the drawing stays beside the list, and on a smaller one it stays above it while the steps pass underneath. The operators page opens with the model in dust.

The terminal keeps two things apart. The left side is the reader's own: a new conversation, the recent ones and the wallet, as plain words on the dust with no panel, border or dashes. A pointed-at row and the open conversation turn white. The site's pages are along the top, in the same links as every other page (`chrome/SiteLinks.tsx`). Below a laptop's width there is no room for them, so they sit at the foot of the menu, under the conversations. One button opens and closes the menu from the same spot. Its two lines turn into a cross, the page slides over, the groups follow one after another, and the dust drifts aside with it. The message box is a see-through fill with no outline.

Everything that opens over a page is one frosted panel (`.glass` in `styles/glass.css`): Connect wallet and the windows on the operators page. Inside it, choices are plain rows that light up. The terminal's model and command lists have no panel: they are plain words on the dust, the chosen one lights up, and what was behind them fades out until they close. Both are as wide as the message box and stay lined up with it while it grows. Only one row is lit at a time, by the mouse or the keyboard. No boxes in the box, no pills, no pink outlines. A window says "our larger models", never one model's name, unless it is about that one model.

The story page has no boxes or pills. The cast is a list of names and line counts, a name opens to tell who the character is, and readers' characters who wait for a later chapter are folded away, and the story is set large with the name of whoever speaks beside the line. Narration has no visible name. The model's fingerprint and the running totals appear only with "How each line was made" on.

## Motion

- Content is there when the page opens. Nothing fades in as you scroll, except the steps of "How it works" on a phone.
- Hover and press answers take 160ms. The highlight in the menu glides between items in 400ms.
- Menus and windows open and close in 400ms, and closing is animated too.
- Movement is for things that are happening: text being written, or something loading.
- In "How it works" the step being read is in full colour and the others are in the faint text colour, never fainter, so all of them can be read.
- On an upright phone or tablet the dust keeps the top half and the words the bottom half. The words of each step stay in place and fade into the next, so no text crosses the drawing. A phone on its side puts them next to each other, as a computer does. Where the page can't tell how far the reader is, every step is simply listed.
- A background worker makes the shapes (`dust/shapeWorker.ts`), so the page answers to touch while they are made. On a touch screen everything pressable is at least 44px tall, and inputs are 16px so iPhones don't zoom.
- Scrolling chooses which shape the dust takes, and the change then plays by itself in 0.9 seconds. A reader who scrolls on before it ends sees the grains turn from where they are towards the new shape in 0.6 seconds, never through the shape of a section already passed. Out of sight, the dust is already in the shape of the nearest section. Scrolling never drives an animation frame by frame, and the page always scrolls normally.
- With reduced motion, each shape is a still picture.

## Words

- Follow [the repo's rules on words](../../CONTRIBUTING.md#words).
- A heading stands on its own. No label above it, no numbers in front of it.
- Buttons say what happens, without arrows.
- GitHub is always in reach: in the header, the hero, "Built in the open" on the homepage, the footer, the terminal's menu and under the story. The addresses live in `chrome/links.ts`.
- The pill beside GitHub in the header opens the token's page on pump.fun in a new tab. It is black and white, and its green shows under the pointer. A phone's menu spells the name out.
- Separate facts with commas or space, not with dots.
