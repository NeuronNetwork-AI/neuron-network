import { DocsFrame } from "../frame/DocsFrame.tsx";
import { Example } from "./Example.tsx";
import { Addresses } from "./Addresses.tsx";
import { Money } from "./Money.tsx";
import { Receipts } from "./Receipts.tsx";
import { Settlement } from "./Settlement.tsx";
import { SDK_SECTIONS } from "./sections.ts";

export function SdkPage() {
  return (
    <DocsFrame path="/docs/sdk.html" sections={SDK_SECTIONS} hasCodeBlocks>
      <p className="eyebrow">Build</p>
      <h1>TypeScript SDK</h1>
      <p className="lead">
        The SDK in <code>packages/sdk/src</code> is what the plugin and tests use: program clients
        and addresses, the allowance math, money parsing, receipts and proofs that match the
        programs byte for byte, the settlement chain and CPI events.
      </p>
      <div className="callout">
        <p>
          The SDK is in the repository, outside npm. Import from <code>packages/sdk/src</code>. It
          builds on <code>@coral-xyz/anchor</code> 0.32, <code>@solana/web3.js</code> 1.x and{" "}
          <code>@solana/spl-token</code>.
        </p>
      </div>
      <Example />
      <Addresses />
      <Money />
      <Receipts />
      <Settlement />
    </DocsFrame>
  );
}
