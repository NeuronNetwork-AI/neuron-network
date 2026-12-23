import { chatInfo } from "../../../packages/model-client/index.cjs";
import type { ModelFile } from "../../../packages/model-client/index.cjs";

const FETCHED = "smollm2-360m-instruct";
const FETCH = "NEURON_FETCH_SMOLLM2=1 npm run model:fetch";
const convert = (name: string): string => `npm run model -- convert --hf ${name} --ctx 2048`;

export function readModel(name: string, read: (name: string) => ModelFile = chatInfo): ModelFile {
  try {
    return read(name);
  } catch (error) {
    const steps = [...(name === FETCHED ? [FETCH] : []), convert(name)];
    throw new Error(`The story's model can't be read. ${(error as Error).message}\nIf it isn't here yet, get it once with:\n  ${steps.join("\n  ")}`);
  }
}
