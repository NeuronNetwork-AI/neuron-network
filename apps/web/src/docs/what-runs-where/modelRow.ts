export type ListedAccount = {
  readonly label: string;
  readonly account: string;
  readonly query?: string;
  readonly after?: string;
};

export type ModelRow = {
  readonly where: string;
  readonly title: string;
  readonly story: readonly string[];
  readonly accounts: readonly ListedAccount[];
  readonly links: readonly { readonly label: string; readonly href: string }[];
};
