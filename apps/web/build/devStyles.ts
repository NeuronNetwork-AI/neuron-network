import { readFileSync } from "node:fs";
import type { EnvironmentModuleNode, HtmlTagDescriptor, Plugin, ViteDevServer } from "vite-plus";
import { entryOf } from "./prerender.ts";

function isStylesheet(module: EnvironmentModuleNode): boolean {
  return module.file?.endsWith(".css") ?? false;
}

function stylesheetsUnder(
  module: EnvironmentModuleNode,
  seen = new Set<EnvironmentModuleNode>(),
): string[] {
  if (seen.has(module)) return [];
  seen.add(module);
  if (isStylesheet(module)) return module.id ? [module.id] : [];
  return [...module.importedModules].flatMap((imported) => stylesheetsUnder(imported, seen));
}

async function styleTag(server: ViteDevServer, id: string): Promise<HtmlTagDescriptor> {
  const { default: css } = await server.ssrLoadModule(`${id}?inline`);
  return { tag: "style", attrs: { "data-vite-dev-id": id }, children: css, injectTo: "head" };
}

async function stylesOf(server: ViteDevServer, file: string): Promise<HtmlTagDescriptor[]> {
  const entry = entryOf(readFileSync(file, "utf8"), file);
  await server.ssrLoadModule(entry);
  const module = server.environments.ssr.moduleGraph.getModuleById(entry);
  if (!module) throw new Error(`${entry} was not loaded`);
  return Promise.all(stylesheetsUnder(module).map((id) => styleTag(server, id)));
}

export function stylesWhileServing(): Plugin {
  return {
    name: "styles-serve",
    apply: "serve",
    transformIndexHtml: {
      order: "post",
      handler: (_html, { filename, server }) => (server ? stylesOf(server, filename) : []),
    },
  };
}
