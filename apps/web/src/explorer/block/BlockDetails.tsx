import { shortened } from "../format/numbers.ts";
import { BlockLink } from "../parts/links.tsx";
import { Folded } from "../parts/Section.tsx";
import { FullTime } from "../parts/When.tsx";
import type { Block } from "../rpc/parseBlock.ts";

type Hinted = { readonly name: string; readonly hint: string; readonly value: string };

function Root({ name, hint, value }: Hinted) {
  return (
    <>
      <dt>
        {name}
        <span className="hint">{hint}</span>
      </dt>
      <dd className="mono">{value}</dd>
    </>
  );
}

function Parent({ slot }: { readonly slot: number | undefined }) {
  if (slot !== undefined) return <BlockLink slot={slot} />;
  return (
    <a className="mono" href="#/block/undefined">
      NaN
    </a>
  );
}

function Roots({ neuron }: { readonly neuron: Block["neuron"] }) {
  if (neuron === "none") return null;
  return (
    <>
      <Root
        name="State root"
        hint="a fingerprint of every account after this block"
        value={neuron.stateRoot}
      />
      <Root
        name="Transactions root"
        hint="a fingerprint of this block's transactions"
        value={neuron.txRoot}
      />
      {neuron.laneRoot !== undefined && (
        <Root
          name="Answers root"
          hint="a fingerprint of the answers written into this block"
          value={neuron.laneRoot}
        />
      )}
    </>
  );
}

export function BlockDetails({ block }: { readonly block: Block }) {
  return (
    <Folded title="Block details">
      <dl className="kvs">
        <dt>Time</dt>
        <dd>
          <FullTime unix={block.blockTime} />
        </dd>
        <dt>Block hash</dt>
        <dd className="mono">{block.blockhash}</dd>
        <dt>Parent block</dt>
        <dd>
          <Parent slot={block.parentSlot} />{" "}
          <span className="mono muted">{shortened(block.previousBlockhash, 8)}</span>
        </dd>
        <dt>Block height</dt>
        <dd>{block.blockHeight ?? "—"}</dd>
        <Roots neuron={block.neuron} />
      </dl>
    </Folded>
  );
}
