const BYTES_IN_GB = 1e9;
const BYTES_IN_MB = 1e6;
const WITHOUT_A_CARD = 2;

export function withModels(base: string, picked: readonly string[]): string {
  return picked.length === 0 ? base : `${base} --models ${picked.join(",")}`;
}

export function testCommand(write: string): string {
  return write.replace(" write --for ", " models --for ");
}

export function onOwnChain(command: string, address: string): string {
  if (!address) return command;
  return command.replace("https://neuronnetwork.dev", address).replace(" --chain-id 1", "");
}

export function sizeText(bytes: number): string {
  return bytes >= BYTES_IN_GB
    ? `${(bytes / BYTES_IN_GB).toFixed(1)} GB`
    : `${Math.max(1, Math.round(bytes / BYTES_IN_MB))} MB`;
}

export function memoryNeed(bytes: number): string {
  return `${sizeText(bytes)} of free memory, or about ${sizeText(bytes * WITHOUT_A_CARD)} without a graphics card`;
}
