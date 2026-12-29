
type Rule = chrome.declarativeNetRequest.Rule;
type Opening = { readonly tab: number; readonly url: string; readonly policy: string };

const LARGEST_ID = 2 ** 30;

const placeOf = (tab: number): string => `opening:${tab}`;

const newId = (): number => 1 + (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % LARGEST_ID;

export function rulesFor({ tab, url, policy }: Opening): Rule[] {
  const condition: Rule["condition"] = { urlFilter: `|${url}|`, tabIds: [tab], resourceTypes: ["main_frame"] };
  const headers = { "Content-Security-Policy": policy, "Cross-Origin-Opener-Policy": "noopener-allow-popups" };
  const responseHeaders = Object.entries(headers).map(([header, value]) => ({ header, operation: "set" as const, value }));
  return [
    { id: newId(), priority: 3, condition, action: { type: "allow" } },
    { id: newId(), priority: 4, condition, action: { type: "modifyHeaders", responseHeaders } },
  ];
}

export async function prepare(opening: Opening): Promise<void> {
  await chrome.declarativeNetRequest.updateSessionRules({ addRules: rulesFor(opening) });
  await chrome.storage.session.set({ [placeOf(opening.tab)]: opening.url });
}

export async function takeOpening(tab: number): Promise<unknown> {
  const place = placeOf(tab);
  const { [place]: url } = await chrome.storage.session.get(place);
  await chrome.storage.session.remove(place);
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  const used = rules.filter(({ condition }) => condition.tabIds?.includes(tab));
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: used.map(({ id }) => id) });
  return url;
}

export async function openChecked(url: string, policy: string): Promise<void> {
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id === undefined) return;
  await prepare({ tab: tab.id, url, policy });
  location.replace(url);
}

