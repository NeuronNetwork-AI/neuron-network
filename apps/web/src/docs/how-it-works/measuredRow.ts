export type MeasuredRow = {
  readonly what: string;
  readonly result: string;
  readonly how: string;
  readonly command?: { readonly name: string; readonly after: string };
  readonly source: string;
};
