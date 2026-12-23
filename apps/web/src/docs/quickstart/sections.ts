export const PREREQUISITES = { id: "prerequisites", title: "Prerequisites", level: 2 } as const;
export const BUILD = { id: "build", title: "Build and test the programs", level: 2 } as const;
export const CHAIN_TESTS = { id: "rollup-tests", title: "Test Neuron Network", level: 2 } as const;
export const NODE = {
  id: "node",
  title: "Run Neuron Network on your computer",
  level: 2,
} as const;
export const SITE = { id: "site", title: "Preview the website", level: 2 } as const;

export const QUICKSTART_SECTIONS = [PREREQUISITES, BUILD, CHAIN_TESTS, NODE, SITE];
