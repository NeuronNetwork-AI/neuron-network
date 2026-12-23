export const counted = (value: number): string => value.toLocaleString("en-US");

export const plural = (count: number, word: string): string => (count === 1 ? word : `${word}s`);

export const capitalised = (word: string): string =>
  word ? word.charAt(0).toUpperCase() + word.slice(1) : "";
