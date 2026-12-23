import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..", "..", "..");

export type PictureFiles = { bold: string; medium: string; mono: string; mark: string; smoke: string };

export const pictureFiles = (fonts: string): PictureFiles => ({
  bold: path.join(fonts, "Satoshi-Bold.ttf"),
  medium: path.join(fonts, "Satoshi-Medium.ttf"),
  mono: path.join(ROOT, "apps", "site", "fonts", "jetbrains-mono.woff2"),
  mark: path.join(ROOT, "apps", "site", "brand", "neuron-mark.png"),
  smoke: path.join(ROOT, "docs", "brand", "neuron-background-3000x1000.png"),
});

export function whyNoPictures(fonts: string): string | null {
  try {
    import.meta.resolve("@napi-rs/canvas");
  } catch {
    return "the drawing library isn't installed";
  }
  const missing = Object.values(pictureFiles(fonts)).find((file) => !fs.existsSync(file));
  return missing === undefined ? null : `no ${path.relative(ROOT, missing)}`;
}
