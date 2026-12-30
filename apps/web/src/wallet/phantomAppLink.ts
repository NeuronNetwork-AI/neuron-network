export const PHANTOM_DOWNLOAD = "https://phantom.app/download";

export const isTouchScreen = () => window.matchMedia("(pointer: coarse)").matches;

export function phantomAppLink(): string {
  const page = encodeURIComponent(location.href);
  return `https://phantom.app/ul/browse/${page}?ref=${encodeURIComponent(location.origin)}`;
}
