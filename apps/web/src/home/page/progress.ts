type Step = {
  readonly state: "done" | "now" | "next";
  readonly text: string;
  readonly badge?: string;
};

const DONE = [
  "An AI that lives on Solana",
  "A chain built for AI",
  "AI writing on chain, nonstop",
  "1,000 times bigger",
  "Readers step into the story",
  "Live on Solana's main network",
  "Anyone can check every block",
  "Your graphics card joins the network",
  "4 billion parameters",
];

export const PROGRESS: readonly Step[] = [
  ...DONE.map((text) => ({ state: "done", text }) as const),
  { state: "now", badge: "Now", text: "Private mode" },
  { state: "next", badge: "Next", text: "H100s and other servers" },
];
