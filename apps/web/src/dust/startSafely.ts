export function startSafely<Started>(start: () => Started): Started | null {
  try {
    return start();
  } catch (error) {
    console.warn("dust:", error);
    return null;
  }
}
