export const LLM_DEVNET = "BfH35VV5cSVsxqU16YJLJQSvSKQjygY5X12Hn8Me5yMt";
export const LLM_DEVNET_MODEL = "CutfHeMxCDB9ytiA9XrVRBepzjTmH42HPXtrpWrQJs7S";
export const LLM_DEVNET_STORY = "4pRrT19FnT8yGGDVRpTkXcGfkfT37HYLuWFYAgEjUSK1";
export const LANE = "NeuronLane111111111111111111111111111111111";
export const PQ_PROGRAM = "NeuronPostQuantumKeys1111111111111111111111";
export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const ASSOCIATED_TOKEN_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";

const KNOWN: readonly (readonly [string, string])[] = [
  [SYSTEM_PROGRAM, "System Program"],
  [TOKEN_PROGRAM, "Token Program"],
  [TOKEN_2022_PROGRAM, "Token-2022"],
  [ASSOCIATED_TOKEN_PROGRAM, "Associated Token"],
  [COMPUTE_BUDGET_PROGRAM, "Compute Budget"],
  [PQ_PROGRAM, "Post-Quantum Keys"],
  ["AddressLookupTab1e1111111111111111111111111", "Address Lookup Table"],
  ["ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW", "Solana Privacy Program"],
  ["regy3WAeRXMYuMYxr5iK3Bf9Arr3PcxGxyzAddbiqDQ", "Privacy Ring registry"],
  ["BPFLoaderUpgradeab1e11111111111111111111111", "BPF Loader (upgradeable)"],
  ["BPFLoader2111111111111111111111111111111111", "BPF Loader"],
  ["NativeLoader1111111111111111111111111111111", "Native Loader"],
  ["SysvarC1ock11111111111111111111111111111111", "Clock sysvar"],
  ["SysvarRent111111111111111111111111111111111", "Rent sysvar"],
  ["Sysvar1nstructions1111111111111111111111111", "Instructions sysvar"],
  ["SysvarEpochSchedu1e111111111111111111111111", "Epoch Schedule sysvar"],
  [LLM_DEVNET, "Language model program"],
  [LLM_DEVNET_MODEL, "Language model"],
  [LLM_DEVNET_STORY, "First story on devnet"],
  ["7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot", "Neuron deployer"],
  [LANE, "Model lane"],
];

export type Directory = {
  readonly label: (address: string) => string | undefined;
  readonly name: (address: string, label: string) => void;
  readonly nameIfUnnamed: (address: string, label: string) => void;
  readonly isLlm: (program: string) => boolean;
  readonly learnLlm: (program: string | undefined) => void;
};

export function createDirectory(): Directory {
  const labels = new Map(KNOWN);
  const llm = new Set([LLM_DEVNET]);
  const name = (address: string, label: string) => void labels.set(address, label);
  const nameIfUnnamed = (address: string, label: string) => {
    if (!labels.has(address)) name(address, label);
  };
  const learnLlm = (program: string | undefined) => {
    if (!program) return;
    llm.add(program);
    nameIfUnnamed(program, "Language model program");
  };
  const label = (address: string) => labels.get(address);
  return { label, name, nameIfUnnamed, isLlm: (program) => llm.has(program), learnLlm };
}
