export const PRIVATE_PAGES: readonly string[] = ["/private/", "/private/receipt/"];
const [QUESTIONS = ""] = PRIVATE_PAGES;

export function isPrivate(address: string, site: string): boolean {
  const { hostname, pathname } = new URL(address);
  const ours = new URL(site).hostname;
  const isOurs = hostname === ours || hostname.endsWith(`.${ours}`);
  return isOurs && pathname.toLowerCase().startsWith("/private");
}

export function pageAsked(search: string): string {
  const asked = new URLSearchParams(search).get("page") ?? QUESTIONS;
  return PRIVATE_PAGES.includes(asked) ? asked : QUESTIONS;
}

export const checkFor = (page: string): string => `check.html?page=${page}`;

export function pageAt(address: string): string {
  const { pathname } = new URL(address);
  return PRIVATE_PAGES.includes(pathname) ? pathname : QUESTIONS;
}

export function onlyOnce(page: string, site: string): string {
  const url = new URL(page, site);
  url.searchParams.set("checked", crypto.randomUUID());
  return url.href;
}
