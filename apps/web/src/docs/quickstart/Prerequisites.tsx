import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { PREREQUISITES } from "./sections.ts";

const TOOLS = [
  {
    tool: "Solana CLI (Agave)",
    version: "3.0.x",
    notes: (
      <>
        Includes <code>cargo-build-sbf</code> and <code>solana-test-validator</code>
      </>
    ),
  },
  {
    tool: "Anchor CLI",
    version: "0.32.1",
    notes: (
      <>
        Programs use <code>anchor-lang</code> 0.32
      </>
    ),
  },
  {
    tool: "Rust",
    version: "via rustup",
    notes: (
      <>
        The repo pins the host toolchain in <code>rust-toolchain.toml</code>
      </>
    ),
  },
  {
    tool: "Node.js",
    version: "22.18 or later, but not 24",
    notes: "For the SDK, plugin and tests",
  },
  { tool: "Python 3", version: "any", notes: "Only to preview the website" },
];

export function Prerequisites() {
  return (
    <>
      <Heading section={PREREQUISITES} />
      <DocsTable
        head={["Tool", "Version", "Notes"]}
        rows={TOOLS.map(({ tool, version, notes }) => [tool, version, notes])}
      />
    </>
  );
}
