export type LineKind = "speech" | "narration";
export type CutLine = { line: string; keep: number };
const NO_LINE: CutLine = { line: "", keep: 0 };
const SENTENCES_MAX = 2;

function sentenceEnd(text: string, max: number): number {
  let sentences = 0;
  let end = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") return end;
    if (/[.!?]/.test(text.charAt(i)) && (i + 1 === text.length || /[\s"]/.test(text.charAt(i + 1)))) {
      sentences += 1;
      end = i + 1;
      if (sentences === max) return end;
    }
  }
  return end;
}

const tidy = (text: string): string => text.replace(/\s+/g, " ").trim().replace(/[,;:]$/, ".");

function quoted(raw: string, open: number, ended: boolean): CutLine {
  const start = open + 1;
  const close = raw.indexOf('"', start);
  const inner = raw.slice(start, close < 0 ? raw.length : close);
  const cut = sentenceEnd(inner, SENTENCES_MAX);
  if (close >= 0 && (cut < 0 || cut >= inner.trimEnd().length || sentenceEnd(inner, SENTENCES_MAX + 1) === cut)) {
    const rest = raw.slice(close + 1);
    const end = sentenceEnd(rest, 1);
    const nextQuote = rest.indexOf('"');
    const line = tidy(inner);
    return line ? { line, keep: close + 1 + (end >= 0 && (nextQuote < 0 || end <= nextQuote) ? end : 0) } : NO_LINE;
  }
  if (cut < 0) return close < 0 && ended && tidy(inner) ? { line: tidy(inner), keep: raw.length } : NO_LINE;
  return { line: tidy(inner.slice(0, cut)), keep: start + cut };
}

function speech(raw: string, name: string, ended: boolean): CutLine {
  const open = raw.indexOf('"');
  if (open >= 0) return quoted(raw, open, ended);
  const [lead] = raw.match(new RegExp(`^\\s*${name}( (said|says|replied|asked|exclaimed|shouted))?[,:]\\s*`, "i")) ?? [];
  if (lead === undefined) return NO_LINE;
  const body = raw.slice(lead.length);
  const cut = sentenceEnd(body, SENTENCES_MAX);
  if (cut < 0) return ended && tidy(body) ? { line: tidy(body), keep: raw.length } : NO_LINE;
  return { line: tidy(body.slice(0, cut)), keep: lead.length + cut };
}

function narration(raw: string, ended: boolean): CutLine {
  const quote = raw.indexOf('"');
  const text = quote < 0 ? raw : raw.slice(0, quote);
  if (/^\s*(the story|this story|so,|\w+:)/i.test(text)) return NO_LINE;
  const cut = sentenceEnd(text, SENTENCES_MAX);
  if (cut < 0) return quote < 0 && ended && tidy(text) && !text.includes("\n") ? { line: tidy(text), keep: text.length } : NO_LINE;
  return { line: tidy(text.slice(0, cut)), keep: cut };
}

export const chatLine = (raw: string, kind: LineKind, name: string, ended: boolean): CutLine => (kind === "speech" ? speech(raw, name, ended) : narration(raw, ended));
