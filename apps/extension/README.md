# Browser extension

Opens Neuron Network's private page only when it is an approved one, and shows a green mark while it is open. If the site was broken into and sends another page, the extension shows a warning instead, before anything can be typed ([#107](https://github.com/NeuronNetwork-AI/neuron-network/issues/107)).

**Not in use yet.** Private questions are still rolling out, and the list of approved pages isn't published. [approved.json](approved.json) is empty, so this version opens no private page at all. The extension isn't in any store.

```bash
npm run extension:build    # writes apps/extension/dist, to load in chrome://extensions with "Load unpacked"
npm run extension:test     # real attacks in a real Chrome, skipped where Chrome isn't installed
```

## How it works

1. Chrome sends every address of a private page to the extension's own page instead (`rules.json` in the build).
2. That page fetches the private page and [checks it](../../packages/private-question/page/README.md) against the approved list. If it isn't approved, it says why and stops there. The site can't hide that warning, because it isn't on the site's page.
3. If it is approved, the extension makes an address that works once and for this tab only, and goes there. Chrome sets the page's rules from the list the extension worked out, so the page can run the approved scripts and nothing else, whatever the site sends this time.
4. The tab gets its mark. Loading the page again starts from step 1.

Chrome 131 or later. It asks for access to the site's own address and nothing else, and sends nothing anywhere except to fetch the page.

## What it stops

Each of these is a test in [in-chrome.test.ts](tests/in-chrome.test.ts):

- A changed page, a page approved only for another version, and a removed one.
- A good page for the check and a changed one for the reader. The changed one can't run a script or send a form.
- A changed script.
- Another page of the site that puts the private address in the address bar, or uses a checked address again.
- Another page of the site that opens the private one and reaches into it.
- A program the site left in the browser earlier (a service worker) that answers in the site's place.

## What it can't do

- **No mark, no check.** A copy of the page at another address isn't stopped, and has no mark. The same goes for a browser where the extension is off, wasn't given access to the site, or isn't allowed in private windows.
- **The mark is about code, not words.** A site that sends the reader another page can still change what it says. It can't read or send what is typed.
- **What the browser keeps** for the private page can be read by the site's other pages, because they share an address.
- **A page removed today** is refused once the list in the extension says so. Reading the list from Solana (#140) will make that at once.
- **The site can tell** that a visitor uses the extension.
