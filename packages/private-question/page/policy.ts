import { textBytes, toBase64 } from "../bytes.ts";

const INLINE_SCRIPT = /<script(?![^>]*\ssrc=)[^>]*>(.*?)<\/script>/gs;
const INLINE_STYLE = /<style[^>]*>(.*?)<\/style>/gs;
const SCRIPT_LIST = /<script type="importmap">(.*?)<\/script>/s;

const quoted = (hashes: readonly string[]): string => hashes.map((hash) => `'${hash}'`).join(" ") || "'none'";

const hashOf = async (text: string): Promise<string> => `sha256-${toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", textBytes(text))))}`;

const hashesOf = (html: string, inline: RegExp): Promise<string[]> => Promise.all([...html.matchAll(inline)].map(([, text = ""]) => hashOf(text)));

function listedScripts(html: string): string[] {
  const list = SCRIPT_LIST.exec(html)?.[1];
  return list === undefined ? [] : Object.values<string>(JSON.parse(list).integrity);
}

export async function policyFor(html: string): Promise<string> {
  const scripts = [...(await hashesOf(html, INLINE_SCRIPT)), ...listedScripts(html)];
  const styles = await hashesOf(html, INLINE_STYLE);
  return [
    "default-src 'none'",
    `script-src ${quoted(scripts)}`,
    `style-src ${quoted(styles)}`,
    "img-src 'self'",
    "font-src 'self'",
    "connect-src 'self' https:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}
