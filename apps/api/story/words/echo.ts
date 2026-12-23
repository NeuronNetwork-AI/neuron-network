const ECHO_SHARE = 0.8;
const ECHO_WORDS_MIN = 4;
const COPY_WORDS_MIN = 6;
const wordsOf = (text: string): string[] => text.toLowerCase().match(/[a-z']+/g) ?? [];
const openingOf = (text: string): string => wordsOf(text).slice(0, ECHO_WORDS_MIN).join(" ");

export function isEcho(line: string, recent: string[]): boolean {
  const said = new Set(wordsOf(line));
  if (said.size < ECHO_WORDS_MIN) return false;
  const sentences = line.split(/(?<=[.!?])\s+/).map((sentence) => new Set(wordsOf(sentence)));
  const copyable = [said, ...sentences].filter(({ size }) => size >= COPY_WORDS_MIN);
  const shared = (words: Set<string>, before: Set<string>): number => [...words].filter((word) => before.has(word)).length;
  return recent.some((earlier) => {
    const before = new Set(wordsOf(earlier));
    if (before.size < ECHO_WORDS_MIN) return false;
    const both = shared(said, before);
    return (
      both / (said.size + before.size - both) >= ECHO_SHARE ||
      copyable.some((words) => shared(words, before) / words.size >= ECHO_SHARE) ||
      openingOf(earlier) === openingOf(line)
    );
  });
}
