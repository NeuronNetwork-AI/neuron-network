import { AppendLog } from "../append-log/index.ts";
import { openPages } from "./pages/opening.ts";
import type { PagesSettings } from "./pages/opening.ts";
import type { Pages } from "./pages/posting.ts";

export function openRecord(file: string | null, log: (line: string) => void): AppendLog | null {
  if (!file) return null;
  try {
    return new AppendLog(file);
  } catch (error) {
    log(`no record of the story is being kept: ${file}: ${(error as Error).message}`);
    return null;
  }
}

export function startPages(settings: PagesSettings | null, record: AppendLog | null, log: (line: string) => void): Pages | null {
  if (!settings) return null;
  if (!record) {
    log("the story's pages aren't being posted: the story has no record here (TERMINAL_STATE)");
    return null;
  }
  try {
    return openPages({ ...settings, file: record.file, say: log });
  } catch (error) {
    log(`the story's pages aren't being posted: ${(error as Error).message}`);
    return null;
  }
}
