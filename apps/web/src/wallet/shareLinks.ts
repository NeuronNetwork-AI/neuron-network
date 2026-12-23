import { isText } from "../server/parseFields.ts";
import { isRecord } from "../server/records.ts";

const SHARE_PAGES = "/feed/share/";

export type CharacterShare = {
  readonly path: string;
  readonly text: string;
};

export type ShareLinks = {
  readonly page: string;
  readonly postOnX: string;
};

export function shareLinks({ path, text }: CharacterShare, origin: string): ShareLinks | null {
  if (!path.startsWith(SHARE_PAGES)) return null;
  const page = `${origin}${path}`;
  const post = `text=${encodeURIComponent(text)}&url=${encodeURIComponent(page)}`;
  return { page, postOnX: `https://x.com/intent/post?${post}` };
}

export function parseShare(value: unknown): CharacterShare | null {
  if (!isRecord(value)) return null;
  const { path, text } = value;
  return isText(path) && isText(text) ? { path, text } : null;
}
