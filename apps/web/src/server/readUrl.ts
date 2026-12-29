export function readUrl(address: string, page?: string): URL | null {
  try {
    return new URL(address, page);
  } catch {
    return null;
  }
}
