import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite-plus";

const PINNED = /^private\/.*\.html$/;
const ENTRY = /<script type="module" crossorigin src="\/([^"]+)">/;
const PRELOADED = /<link rel="modulepreload" crossorigin href="\/([^"]+)">/g;

type Script = {
  readonly code: string;
  readonly imports: readonly string[];
  readonly dynamicImports: readonly string[];
  readonly styles: readonly string[];
};
type Scripts = ReadonlyMap<string, Script>;

function reachedFrom(entry: string, scripts: Scripts): Map<string, Script> {
  const reached = new Map<string, Script>();
  const waiting = [entry];
  for (let file = waiting.pop(); file !== undefined; file = waiting.pop()) {
    if (reached.has(file)) continue;
    const script = scripts.get(file);
    if (!script) throw new Error(`${file} was not built`);
    reached.set(file, script);
    waiting.push(...script.imports, ...script.dynamicImports);
  }
  return new Map([...reached].sort(([one], [other]) => (one < other ? -1 : 1)));
}

function hashOf(code: string): string {
  return `sha256-${createHash("sha256").update(code).digest("base64")}`;
}

function alreadyInside(reached: ReadonlyMap<string, Script>): string {
  const styles = new Set([...reached.values()].flatMap((script) => script.styles));
  return [...styles]
    .map((file) => `<link rel="stylesheet" disabled href="/${file}">\n    `)
    .join("");
}

export function withScriptsPinned(html: string, scripts: Scripts): string {
  const entry = ENTRY.exec(html)?.[1];
  if (!entry) throw new Error("a pinned page needs one module script");
  const reached = reachedFrom(entry, scripts);
  const integrity = Object.fromEntries(
    [...reached].map(([file, { code }]) => [`/${file}`, hashOf(code)]),
  );
  const pinned = (file: string) => `integrity="${integrity[`/${file}`]}"`;
  const list = `<script type="importmap">${JSON.stringify({ integrity })}</script>\n    `;
  return html
    .replace(
      ENTRY,
      (_, file: string) =>
        `${alreadyInside(reached)}${list}<script type="module" crossorigin ${pinned(file)} src="/${file}">`,
    )
    .replace(
      PRELOADED,
      (_, file: string) => `<link rel="modulepreload" crossorigin ${pinned(file)} href="/${file}">`,
    );
}

export function pinScripts(): Plugin {
  return {
    name: "scripts-pinned",
    apply: "build",
    enforce: "post",
    writeBundle({ dir = "" }, bundle) {
      const built = Object.values(bundle);
      const scripts = new Map(
        built.flatMap((file) =>
          file.type === "chunk"
            ? [[file.fileName, { ...file, styles: [...(file.viteMetadata?.importedCss ?? [])] }]]
            : [],
        ),
      );
      for (const file of built) {
        if (file.type !== "asset" || !PINNED.test(file.fileName)) continue;
        const page = withScriptsPinned(String(file.source), scripts);
        writeFileSync(path.join(dir, file.fileName), page);
        const fingerprint = createHash("sha256").update(page).digest("hex");
        this.info(`${file.fileName} has the fingerprint ${fingerprint}`);
      }
    },
  };
}
