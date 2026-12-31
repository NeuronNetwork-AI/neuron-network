import fs from "node:fs";

export function writeWhole(file: string, text: string): void {
  const next = `${file}.next`;
  fs.writeFileSync(next, text);
  fs.renameSync(next, file);
}
