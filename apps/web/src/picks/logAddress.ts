export function logAddressOn(serverAddress: string): string {
  return `${serverAddress}/feed/picks`;
}

export function opensNewTab(href: string, pageOrigin: string): boolean {
  return /^https?:/.test(href) && !href.startsWith(pageOrigin);
}
