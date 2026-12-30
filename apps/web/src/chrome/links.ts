import { CONTRACT_ADDRESS } from "./contractAddress.ts";

export type MenuPage =
  | "story"
  | "terminal"
  | "models"
  | "explorer"
  | "operators"
  | "checkup"
  | "docs"
  | "roadmap";

export type MenuLink = {
  readonly page: MenuPage;
  readonly label: string;
  readonly href: string;
};

export type ExploreLink = MenuLink & { readonly about: string; readonly icon: string };

export type FooterLink = {
  readonly label: string;
  readonly href: string;
};

export const HOME = "/";
export const PROFILE = "/profile/";
export const OFFICIAL_LINKS = "/docs/what-runs-where/";
export const GITHUB = "https://github.com/NeuronNetwork-AI";
export const REPOSITORY = `${GITHUB}/neuron-network`;
export const CONTRIBUTING = `${REPOSITORY}/blob/main/CONTRIBUTING.md`;
export const X_ACCOUNT = "https://x.com/NeuronNetworkAI";
export const PUMP_FUN = `https://pump.fun/coin/${CONTRACT_ADDRESS}`;

export const TERMINAL: MenuLink = { page: "terminal", label: "Terminal", href: "/terminal/" };

export const EXPLORE_LINKS: readonly ExploreLink[] = [
  {
    page: "story",
    label: "Live story",
    href: "/story/",
    about: "A story a language model writes on chain",
    icon: "M5 5a2 2 0 0 1 2-2h12v18H7a2 2 0 0 1-2-2V5Zm0 14a2 2 0 0 1 2-2h12",
  },
  {
    page: "models",
    label: "Models",
    href: "/models/",
    about: "The language models the network runs",
    icon: "m12 3 9 5-9 5-9-5 9-5ZM3 13l9 5 9-5",
  },
  {
    page: "explorer",
    label: "Explorer",
    href: "/explorer/",
    about: "Look up recent blocks, transactions and accounts",
    icon: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  },
  {
    page: "operators",
    label: "Operators",
    href: "/operators/",
    about: "Run a machine for the network",
    icon: "M4 4h16v7H4zM4 13h16v7H4zM8 7.5h.01M8 16.5h.01",
  },
  {
    page: "checkup",
    label: "Check-up",
    href: "/checkup/",
    about: "Find fake addresses in a wallet's history",
    icon: "M12 3 5 6v5c0 4.6 2.9 8.2 7 10 4.1-1.8 7-5.4 7-10V6l-7-3Zm-3 9 2.2 2.2L15.2 10",
  },
];

export const READING_LINKS: readonly MenuLink[] = [
  { page: "docs", label: "Docs", href: "/docs/" },
  { page: "roadmap", label: "Roadmap", href: "/docs/roadmap/" },
];

export const FOOTER_LINKS: readonly FooterLink[] = [
  { label: "Live story", href: "/story/" },
  { label: "Terminal", href: "/terminal/" },
  { label: "Models", href: "/models/" },
  { label: "Explorer", href: "/explorer/" },
  { label: "Operators", href: "/operators/" },
  { label: "Check-up", href: "/checkup/" },
  { label: "Docs", href: "/docs/" },
  { label: "How it works", href: "/docs/how-it-works/" },
  { label: "Notices", href: "/licenses/NOTICE.txt" },
];
