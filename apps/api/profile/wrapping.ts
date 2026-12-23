const HALVINGS = 12;

export type TextMeasure = { measureText: (text: string) => { width: number } };

const joined = (line: string, word: string): string => (line ? `${line} ${word}` : word);

export function wrap(measure: TextMeasure, text: string, maxWidth: number): string[] {
  const fits = (part: string): boolean => measure.measureText(part).width <= maxWidth;
  const charactersThatFit = (line: string, word: string): number => {
    let count = word.length - 1;
    while (count > 1 && !fits(joined(line, word.slice(0, count)))) count -= 1;
    return count;
  };

  const lines: string[] = [];
  let line = "";
  for (const whole of text.split(" ")) {
    let word = whole;
    while (word.length > 1 && !fits(word)) {
      const count = charactersThatFit(line, word);
      lines.push(joined(line, word.slice(0, count)));
      line = "";
      word = word.slice(count);
    }
    if (line && !fits(joined(line, word))) {
      lines.push(line);
      line = word;
    } else line = joined(line, word);
  }
  return line ? [...lines, line] : lines;
}

export function wrapEvenly(measure: TextMeasure, text: string, maxWidth: number): string[] {
  let evenest = wrap(measure, text, maxWidth);
  if (evenest.length < 2) return evenest;
  const mostLines = evenest.length;
  let tooNarrow = maxWidth / mostLines;
  let wideEnough = maxWidth;
  for (let i = 0; i < HALVINGS; i++) {
    const width = (tooNarrow + wideEnough) / 2;
    const lines = wrap(measure, text, width);
    if (lines.length <= mostLines) {
      evenest = lines;
      wideEnough = width;
    } else tooNarrow = width;
  }
  return evenest;
}
