const CHECKED = { text: "✓", title: "This private page is an approved one" };
const NOT_CHECKED = { text: "", title: "" };

async function show(tabId: number, { text, title }: typeof CHECKED): Promise<void> {
  await chrome.action.setBadgeText({ tabId, text });
  await chrome.action.setTitle({ tabId, title });
}

export const unmark = (tab: number): Promise<void> => show(tab, NOT_CHECKED);

export async function markWhileAt(address: string, tab: number): Promise<void> {
  await show(tab, CHECKED);
  const { url } = await chrome.tabs.get(tab);
  if (url !== address) await unmark(tab);
}
