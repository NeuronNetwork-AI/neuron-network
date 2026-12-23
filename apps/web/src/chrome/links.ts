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

export type FooterLink = {
  readonly label: string;
  readonly href: string;
};

export const HOME = "/";
export const PROFILE = "/profile/";
export const OFFICIAL_LINKS = "/docs/what-runs-where/";
export const X_ACCOUNT = "https://x.com/NeuronNetworkAI";

export const MENU_LINKS: readonly MenuLink[] = [
  { page: "story", label: "Live story", href: "/story/" },
  { page: "terminal", label: "Terminal", href: "/terminal/" },
  { page: "models", label: "Models", href: "/models/" },
  { page: "explorer", label: "Explorer", href: "/explorer/" },
  { page: "operators", label: "Operators", href: "/operators/" },
  { page: "checkup", label: "Check-up", href: "/checkup/" },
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
