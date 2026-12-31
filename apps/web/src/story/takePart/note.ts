export type NotePart =
  | string
  | { readonly text: string; readonly href: string; readonly isShare: boolean };

export type Note = {
  readonly parts: readonly NotePart[];
  readonly isTold: boolean;
};

export const NO_NOTE: Note = { parts: [], isTold: false };

export const told = (...parts: readonly NotePart[]): Note => ({ parts, isTold: true });

export const quietly = (...parts: readonly NotePart[]): Note => ({ parts, isTold: false });

export const linkTo = (text: string, href: string, isShare = false): NotePart => ({
  text,
  href,
  isShare,
});
