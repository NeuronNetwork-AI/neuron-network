export const ADDRESS_PATTERN = "^[1-9A-HJ-NP-Za-km-z]{32,44}$";

const ADDRESS = new RegExp(ADDRESS_PATTERN);
const LONGEST_SHOWN_WHOLE = 12;

export function isAddress(text: string): boolean {
  return ADDRESS.test(text);
}

export function shortAddress(address: string): string {
  if (address.length <= LONGEST_SHOWN_WHOLE) return address;
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}
