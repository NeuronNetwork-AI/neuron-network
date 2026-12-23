const LEADING_SPACE = /^\s+/;
const FIRST_SENTENCE = /^[^\n]*?[.!?](?=\s|"|$)/;

export function cutDisplay(raw: string, isSpeech: boolean): string {
  const text = raw.replace(LEADING_SPACE, "");
  if (isSpeech) {
    const [quoted = ""] = text.split('"');
    const [line = ""] = quoted.split("\n");
    return line;
  }
  const sentence = FIRST_SENTENCE.exec(text);
  const [firstLine = ""] = text.split("\n");
  return sentence ? sentence[0] : firstLine;
}
