const FACE = /url\('\/\/(cdn\.fontshare\.com\/[^']+\.woff2)'\)[^}]*?font-weight: (\d+)/g;

export type FontFile = { readonly weight: string; readonly address: string };

export function fontFilesIn(stylesheet: string): FontFile[] {
  return [...stylesheet.matchAll(FACE)].map(([, place = "", weight = ""]) => ({
    weight,
    address: `https://${place}`,
  }));
}
