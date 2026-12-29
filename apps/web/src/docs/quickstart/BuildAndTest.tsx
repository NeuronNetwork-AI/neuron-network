import { CodeBlock } from "../frame/CodeBlock.tsx";
import { Heading } from "../frame/Heading.tsx";
import { BUILD_AND_TEST, TEST_CHAIN } from "./commands.ts";
import { BUILD, CHAIN_TESTS } from "./sections.ts";

function RustPin() {
  return (
    <div className="callout">
      <p>
        <strong>Why the Rust 1.84 pin?</strong> Solana&apos;s SBF compiler ships Cargo 1.84, which
        can&apos;t build edition-2024 crates, so the program crates declare{" "}
        <code>rust-version = &quot;1.84&quot;</code> and the lockfile is resolved for it. If you
        refresh it, run <code>CARGO_RESOLVER_INCOMPATIBLE_RUST_VERSIONS=fallback cargo update</code>
        , then <code>cargo update -p blake3 --precise 1.8.2</code>.
      </p>
    </div>
  );
}

export function BuildAndTest() {
  return (
    <>
      <Heading section={BUILD} />
      <CodeBlock code={BUILD_AND_TEST} />
      <p>
        <code>anchor test</code> starts a validator, loads the six programs as upgradeable (the
        provider wallet is their upgrade authority, like a real deploy), refreshes the IDLs in{" "}
        <code>packages/sdk/idl</code>, builds the agent plugin and runs every suite.
      </p>
      <RustPin />
      <Heading section={CHAIN_TESTS} />
      <CodeBlock code={TEST_CHAIN} />
      <p>
        The Neuron Network test suite includes <code>neuron_allowance</code> running unchanged on
        it, the bytecode-vs-<code>sol_infer</code> cost comparison (run with{" "}
        <code>-- --nocapture</code> to see it) and a regression test for every security finding.
      </p>
    </>
  );
}
