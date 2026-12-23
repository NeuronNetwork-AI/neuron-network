const BYTES_IN_GB = 1e9;
const BYTES_IN_MB = 1e6;

export function writeCommand(
  base: string,
  picked: readonly string[],
  all: readonly string[],
): string {
  return picked.length === all.length ? base : `${base} --models ${picked.join(",")}`;
}

export function onOwnChain(command: string, address: string): string {
  if (!address) return command;
  return command.replace("https://neuronnetwork.dev", address).replace(" --chain-id 1", "");
}

export function downloadSize(bytes: number): string {
  return bytes >= BYTES_IN_GB
    ? `${(bytes / BYTES_IN_GB).toFixed(1)} GB`
    : `${Math.max(1, Math.round(bytes / BYTES_IN_MB))} MB`;
}
