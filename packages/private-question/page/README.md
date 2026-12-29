# Checking the private page

Everything private happens on the asker's device, in code the site sends. A site that was broken into could send other code, which reads the question before it is locked. This folder tells an approved page from a changed one, and works out the only scripts an approved page may run ([#107](https://github.com/NeuronNetwork-AI/neuron-network/issues/107)). **No list of approved pages is published yet.** It belongs to the rules on Solana (#140), so for now the caller hands it in.

```ts
const page = await checkPage({ url, rules, version });
if (page.verdict === "approved") show(page.html, page.policy);
```

| Verdict | What it means |
|---|---|
| `approved` | The page is in the version of the rules this app is on |
| `other-version` | It is approved, but in a version this app hasn't moved to, or has left |
| `removed` | It was taken off the list. That holds in every version at once |
| `not-approved` | Nobody approved it, so it may have been changed |

## One fingerprint covers all the code

A page's fingerprint is the SHA-256 of its HTML. The [site's build](../../../apps/web/build/pinScripts.ts) writes into the HTML of every page under `/private/` the SHA-256 of each script the page can ever load, including those it loads later. So a script can't change without the fingerprint changing, and a browser refuses a script that doesn't match.

Two builds of the same commit give the same bytes. Anyone can compare the page they are sent with the one they built:

```bash
npm --prefix apps/web ci && npm --prefix apps/web run build
shasum -a 256 apps/web/dist/private/index.html
curl -s https://neuronnetwork.dev/private/ | shasum -a 256
```

The build prints the fingerprints too. `VITE_PRIVATE_TRIAL` is part of the page, so set it to the same value, or leave it out as the site does. The build also has to reach Fontshare for the site's font: without it, the page asks for the font elsewhere and its fingerprint is different.

## Why there is a policy as well

A server can send one page to whoever checks and another to whoever reads. So `checkPage` hands back the page it checked, and a `policy`: the value of a `Content-Security-Policy` header that names the approved scripts and styles by their bytes. Whoever shows the page sets that header themselves, as the [browser extension](../../../apps/extension/README.md) does. The browser then runs nothing else, whatever the server sends.

Tried by hand in Chrome 159 on 2026-12-29 with the real page. With the policy set, a script that was added, a script that was changed, and a list of scripts that was swapped were all refused before they ran.

## What this leaves out

- **Pictures and fonts** aren't in the fingerprint. They can't run or send anything, but a changed one could look different.
- **Other pages of the site** share its address, so a changed one could read what the private page keeps in the browser. An address of its own for the private page would end that.
- **Someone who uses neither the extension nor the kit** isn't protected. A changed page would hide any warning of its own.
