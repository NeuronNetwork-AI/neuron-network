import type { Directory } from "./labels.ts";
import { parseProgramIdl } from "./parseProgramIdl.ts";
import type { ProgramIdl } from "./parseProgramIdl.ts";

const SHOWN_PROGRAMS = {
  neuron_allowance: "Neuron Allowance",
  neuron_bridge: "Neuron Bridge",
  neuron_receipts: "Neuron Receipts",
  neuron_settlement: "Neuron Settlement",
} as const;

export type LoadedProgram = ProgramIdl & { readonly label: string };
export type Programs = ReadonlyMap<string, LoadedProgram>;

export type FetchIdl = (path: string) => Promise<Response>;

async function loadOne(fetchIdl: FetchIdl, name: string): Promise<ProgramIdl | null> {
  try {
    const response = await fetchIdl(`idl/${name}.json`);
    return parseProgramIdl(await response.json());
  } catch {
    return null;
  }
}

export async function loadPrograms(fetchIdl: FetchIdl, directory: Directory): Promise<Programs> {
  const programs = new Map<string, LoadedProgram>();
  await Promise.all(
    Object.entries(SHOWN_PROGRAMS).map(async ([name, label]) => {
      const idl = await loadOne(fetchIdl, name);
      if (!idl) return;
      programs.set(idl.address, { ...idl, label });
      directory.name(idl.address, label);
    }),
  );
  return programs;
}
