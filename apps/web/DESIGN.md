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

- Pink is for the one filled button in a view, links and focus. "Connect wallet" in the header is the light button, so it doesn't compete with it.
- Links have no underline. Colour and a heavier weight set them apart from the text around them.
- Green is for live and done. Orange is for "now" and errors.
- Most of a page is background, surface and the text greys.
- Text on pink uses `--color-on-primary`, never grey.

## Space, corners and depth

- Space between groups is clearly larger than space inside one. Sections are `--section` apart.
- Corners go from 4 to 24px. Something inside a card has a smaller corner than the card.
- A card is for a repeated or separate thing. A note is a tinted block, never a stripe down its side.

## Layout

- Content is at most 1200px wide and starts at the same left edge as the header. `.page` gives a page that edge. `.page--column` keeps its panels to one readable column, and `.page--aside` puts the explanation beside the task on a wide screen and under it on a smaller one.
- A page opens with its title and its action near the top. No full-height opening screens except the homepage.
- No card inside a card.
- On a phone: one column, controls at least 44px tall, nothing scrolls sideways except code and diagrams.
- Docs tables stack on a phone: the first cell is the title and the rest are labelled lines under it.
- Long reference lists are folded, so the page is a list of names to open.
- The live story and the chat fill the screen. On a phone the story gives up its footer and most of its introduction, so the lines have room.

## Menu

- The header holds Terminal, Explore, Docs, Roadmap and "Connect wallet". Every other page is under Explore, with one line saying what it is.
- Explore opens under the mouse, at a tap or from the keyboard. On a phone the whole menu is one list.
- What is live is said in plain text with a still dot (`.live-mark`), never in a pill.

## Signature

Dust. On the homepage a field of grains gathers into a neuron, and the same grains take a new shape for each step of "How it works": the model, the chain, a block, a step, the sum. There is one field behind both, so two neurons never sit near each other. A thread of the same dust runs under the live story, and light travels along it each time a line ends.

In the terminal, faint neurons fire behind the conversation while the model writes. Nothing else on the site is decoration, and nothing follows the mouse.

## Motion

- Content is there when the page opens. Nothing fades in as you scroll.
- Hover and press answers take 160ms. The highlight in the menu glides between items in 400ms.
- Movement is for things that are happening: text being written, or something loading.
- Scrolling chooses which shape the dust takes, and the change then plays at its own pace. Scrolling never drives an animation frame by frame, and the page always scrolls normally.
- With reduced motion, each shape is a still picture.

## Words

- Follow [the repo's rules on words](../../CONTRIBUTING.md#words).
- A heading stands on its own. No label above it, no numbers in front of it.
- Buttons say what happens, without arrows.
- Separate facts with commas or space, not with dots.
