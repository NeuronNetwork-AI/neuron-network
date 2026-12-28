export const DONE = { id: "done-h", title: "Done", note: "9 steps", state: "done" } as const;
export const NOW = { id: "now-h", title: "Now", note: "In progress", state: "now" } as const;
export const NEXT = { id: "next-h", title: "Next", note: "In this order", state: "next" } as const;
export const FINALE = { id: "end-h", title: "Our LLM" } as const;

export const MILESTONE_TRACK = { id: "track-poc", label: "Milestone 1: the foundation" } as const;
export const LATER_TRACK = { id: "track-since", label: "Since then" } as const;
