export function finish(code: number): void {
  process.stderr.write("", () => process.stdout.write("", () => process.exit(code)));
}
