import { globSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import type { Browser } from "playwright-core";
import { OLD_SITE, OUTPUT } from "../build/places.ts";
import { lookAt, outlineScript } from "./browserPage.ts";
import type { Look } from "./browserPage.ts";
import { differencesBetween } from "./differences.ts";
import type { Scenario } from "./scenario.ts";
import { addressOf, serveFolder } from "./serveFolder.ts";

const WIDTHS = [360, 768, 1280, 1920];
const SCENARIOS_AT_ONCE = 4;
const PICTURES = path.join(import.meta.dirname, "pictures");

type ScenarioFile = { readonly scenarios: readonly Scenario[] };

async function scenariosOf(names: readonly string[]): Promise<Scenario[]> {
  const files = globSync("scenarios/*.ts", { cwd: import.meta.dirname }).filter(
    (file) => names.length === 0 || names.includes(path.basename(file, ".ts")),
  );
  if (files.length === 0) throw new Error(`no scenarios for ${names.join(", ")}`);
  const loaded: ScenarioFile[] = await Promise.all(files.map((file) => import(`./${file}`)));
  return loaded.flatMap(({ scenarios }) => scenarios);
}

const outline = await outlineScript();
const servers = await Promise.all([serveFolder(OLD_SITE), serveFolder(OUTPUT)]);
const [oldSite = "", newSite = ""] = servers.map(addressOf);

function keepPictures(name: string, { pictures }: Look): void {
  pictures.forEach((picture, index) => {
    writeFileSync(index === 0 ? `${name}.png` : `${name}-${index + 1}.png`, picture);
  });
}

async function differencesAt(
  browser: Browser,
  scenario: Scenario,
  width: number,
): Promise<string[]> {
  const before = await lookAt(browser, oldSite, scenario, width, outline);
  const after = await lookAt(browser, newSite, scenario, width, outline);
  const picture = path.join(PICTURES, `${scenario.name.replaceAll(" ", "-")}-${width}`);
  keepPictures(`${picture}-old`, before);
  keepPictures(`${picture}-new`, after);
  return differencesBetween(before, after);
}

async function compareAt(browser: Browser, scenario: Scenario, width: number): Promise<boolean> {
  const place = `${scenario.name}, ${width} wide`;
  const atFirst = await differencesAt(browser, scenario, width);
  if (atFirst.length === 0) {
    console.log(`same  ${place}`);
    return true;
  }
  const again = await differencesAt(browser, scenario, width);
  if (again.length === 0) {
    console.log(`same  ${place}, at the second look (at first: ${atFirst.join("; ")})`);
    return true;
  }
  console.log([`DIFFERENT  ${place}`, ...again].join("\n    "));
  return false;
}

mkdirSync(PICTURES, { recursive: true });
const launch = (args: string[]) => chromium.launch({ channel: "chrome", args });
const browser = await launch([]);
const steadyBrowser = await launch(["--disable-gpu-rasterization"]);
const waiting = [...(await scenariosOf(process.argv.slice(2)))];
const results: boolean[] = [];

async function compareWaiting(): Promise<void> {
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    const scenario = next;
    const drawsWith = scenario.drawsWithoutGpu ? steadyBrowser : browser;
    const sameAt = WIDTHS.map((width) => compareAt(drawsWith, scenario, width));
    results.push(...(await Promise.all(sameAt)));
  }
}

await Promise.all(Array.from({ length: SCENARIOS_AT_ONCE }, compareWaiting));
await Promise.all([browser.close(), steadyBrowser.close()]);
servers.forEach((server) => server.close());
process.exitCode = results.every(Boolean) ? 0 : 1;
