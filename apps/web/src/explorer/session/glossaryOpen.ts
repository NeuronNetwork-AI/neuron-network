export function isGlossaryOpen(): boolean {
  return document.querySelector("[data-glossary]")?.hasAttribute("open") ?? false;
}
