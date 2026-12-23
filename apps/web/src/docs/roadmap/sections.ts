export const DONE = { id: "done-h", title: "Done", note: "9 steps" } as const;
export const NOW = { id: "now-h", title: "Now", note: "Being built" } as const;
export const NEXT = { id: "next-h", title: "Next", note: "In this order" } as const;
export const FINALE = { id: "end-h", title: "Our LLM" } as const;

export const MILESTONE_TRACK = {
  id: "track-poc",
  label: "Milestone 1: proof of concept",
  className: "rm__track rm__track--milestone caption",
} as const;
export const LATER_TRACK = {
  id: "track-since",
  label: "Since then",
  className: "rm__track caption",
} as const;
