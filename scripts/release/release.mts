import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { filesToAdd, missingFrom, notBuilt, stillComing, withNews } from "./downloads.mts";
import type { Asset, Platform } from "./downloads.mts";

export type Gh = (args: readonly string[], input?: string) => string;
type Release = { readonly body: string | null; readonly assets: readonly Asset[] };

const isNotFound = (error: unknown) => error instanceof Error && error.message.includes("HTTP 404");

function released(gh: Gh, tag: string): Release | null {
  try {
    return JSON.parse(gh(["api", `repos/{owner}/{repo}/releases/tags/${tag}`]));
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

function create(gh: Gh, tag: string): Release {
  try {
    gh(["release", "create", tag, "--verify-tag", "--title", tag, "--generate-notes"]);
  } catch (error) {
    const madeByAnother = released(gh, tag);
    if (madeByAnother) return madeByAnother;
    throw error;
  }
  return { body: "", assets: [] };
}

function filesIn(folder: string): Asset[] {
  return fs.readdirSync(folder).map((name) => {
    const hash = crypto.createHash("sha256").update(fs.readFileSync(path.join(folder, name)));
    return { name, digest: `sha256:${hash.digest("hex")}` };
  });
}

function tellReaders(gh: Gh, tag: string, said: (missing: Platform[]) => string): Platform[] {
  const release = released(gh, tag);
  const missing = missingFrom(tag, release?.assets ?? []);
  if (!release) return missing;
  const body = release.body ?? "";
  const next = withNews(body, missing.length === 0 ? null : said(missing));
  if (next !== body) gh(["release", "edit", tag, "--notes-file", "-"], next);
  return missing;
}

export function addDownload(gh: Gh, tag: string, folder: string): string[] {
  const release = released(gh, tag) ?? create(gh, tag);
  const names = filesToAdd(filesIn(folder), release.assets);
  if (names.length > 0) gh(["release", "upload", tag, ...names.map((name) => path.join(folder, name))]);
  tellReaders(gh, tag, stillComing);
  return names;
}

function openTicket(gh: Gh, tag: string, missing: readonly Platform[], run: string): void {
  const title = `${tag} is missing a download: ${missing.map(({ said }) => said).join(", ")}`;
  const open: { title: string }[] = JSON.parse(gh(["issue", "list", "--state", "open", "--search", `${tag} in:title`, "--json", "title"]));
  if (open.some((ticket) => ticket.title === title)) return;
  const body = `Every try to build it failed. Whatever was built is on the release.\n\nOpen [the run](${run}) and choose "Re-run failed jobs". The download is added to the release once it is built, and nothing already there is replaced. Close this once it is there.`;
  gh(["issue", "create", "--title", title, "--body", body]);
}

export function finish(gh: Gh, tag: string, run: string): Platform[] {
  const missing = tellReaders(gh, tag, notBuilt);
  if (missing.length > 0) openTicket(gh, tag, missing, run);
  return missing;
}
