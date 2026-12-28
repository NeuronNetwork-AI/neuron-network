export function fakeScreen(matches: boolean) {
  return () => ({ matches, addEventListener: () => {}, removeEventListener: () => {} });
}
