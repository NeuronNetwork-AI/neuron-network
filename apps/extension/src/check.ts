import { checkPage } from "../../../packages/private-question/page/index.ts";
import { onlyOnce, pageAsked } from "./addresses.ts";
import { readApproved } from "./approved.ts";
import { openChecked } from "./opening.ts";
import { WORDS } from "./words.ts";
import type { Problem } from "./words.ts";

function show(problem: Problem, fingerprint = ""): void {
  const { title, text } = WORDS[problem];
  document.title = title;
  document.body.dataset["state"] = "stopped";
  const which = fingerprint && `Fingerprint of the page it sent: ${fingerprint}`;
  for (const [part, words] of Object.entries({ title, text, fingerprint: which })) {
    const place = document.querySelector(`[data-part=${part}]`);
    if (place) place.textContent = words;
  }
}

async function check(): Promise<void> {
  const { site, version, rules } = await readApproved();
  const page = pageAsked(location.search);
  const checked = await checkPage({ url: new URL(page, site).href, rules, version });
  if (checked.verdict !== "approved") return show(checked.verdict, checked.fingerprint);
  await openChecked(onlyOnce(page, site), checked.policy);
}

document.querySelector("button")?.addEventListener("click", () => location.reload());

if (new URLSearchParams(location.search).get("found") === "worker") show("worker");
else check().catch(() => show("unreachable"));
