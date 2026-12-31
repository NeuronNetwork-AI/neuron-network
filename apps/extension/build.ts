import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import approved from "./approved.json" with { type: "json" };
import { checkFor, PRIVATE_PAGES } from "./src/addresses.ts";
import type { Listed } from "./src/approved.ts";

const HERE = import.meta.dirname;
const ICON = path.join(HERE, "../site/apple-touch-icon.png");

const manifestFor = (site: string) => ({
  manifest_version: 3,
  name: "Neuron Network private page check",
  version: "0.1.0",
  description: "Opens Neuron Network's private page only when it is an approved one.",
  minimum_chrome_version: "131",
  permissions: ["declarativeNetRequestWithHostAccess", "storage"],
  host_permissions: [`${site}/*`],
  background: { service_worker: "background.js", type: "module" },
  icons: { 180: "icon.png" },
  action: { default_title: "Neuron Network private page check" },
  content_scripts: [{ matches: [`${site}/private/*`], js: ["guard.js"], run_at: "document_start" }],
  web_accessible_resources: [{ resources: ["check.html"], matches: [`${site}/*`] }],
  declarative_net_request: { rule_resources: [{ id: "check", enabled: true, path: "rules.json" }] },
});

const checkInstead = (address: string, page: string, id: number) => ({
  id,
  priority: 1,
  condition: { urlFilter: address, resourceTypes: ["main_frame"] },
  action: { type: "redirect", redirect: { extensionPath: `/${checkFor(page)}` } },
});

function rulesFor(site: string): object[] {
  const { host } = new URL(site);
  const [questions = "", ...others] = PRIVATE_PAGES;
  const exact = others.map((page, index) => ({ ...checkInstead(`||${host}${page}`, page, index + 2), priority: 2 }));
  return [checkInstead(`||${host}/private`, questions, 1), ...exact];
}

export async function buildExtension(folder: string, list: Listed): Promise<void> {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  cpSync(path.join(HERE, "pages/check.html"), path.join(folder, "check.html"));
  cpSync(ICON, path.join(folder, "icon.png"));
  const files = { "manifest.json": manifestFor(list.site), "rules.json": rulesFor(list.site), "approved.json": list };
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(folder, name), JSON.stringify(content, null, 2));
  const entryPoints = ["src/background.ts", "src/check.ts", "src/guard.ts", "pages/check.css"].map((file) => path.join(HERE, file));
  await build({ entryPoints, entryNames: "[name]", outdir: folder, absWorkingDir: HERE, bundle: true, format: "esm", target: "chrome131", logLevel: "warning" });
}

if (import.meta.main) await buildExtension(path.join(HERE, "dist"), approved);
