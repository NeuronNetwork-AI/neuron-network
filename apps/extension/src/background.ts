import { checkFor, isPrivate, pageAt } from "./addresses.ts";
import { readApproved } from "./approved.ts";
import { inTurn } from "./in-turn.ts";
import { markWhileAt, unmark } from "./mark.ts";
import { takeOpening } from "./opening.ts";

async function moved(tab: number, address: string): Promise<void> {
  const { site } = await readApproved();
  if (!isPrivate(address, site)) return unmark(tab);
  if ((await takeOpening(tab)) === address) return markWhileAt(address, tab);
  await chrome.tabs.update(tab, { url: chrome.runtime.getURL(checkFor(pageAt(address))) });
}

chrome.tabs.onUpdated.addListener((tab, { url }) => {
  if (url) inTurn(tab, () => moved(tab, url));
});

void chrome.action.setBadgeBackgroundColor({ color: "#14f195" });
