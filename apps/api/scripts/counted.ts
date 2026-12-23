export const shown = (count: number): string => count.toLocaleString("en-US");
export const counted = (count: number, word: string): string => `${shown(count)} ${word}${count === 1 ? "" : "s"}`;
