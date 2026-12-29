import { Heading, IdLine } from "../parts/Heading.tsx";
import { Panel, Section } from "../parts/Section.tsx";
import { Summary } from "../parts/Summary.tsx";
import { sectionIds, useAround } from "../parts/surroundings.ts";
import { Sk, SkRows, Wait } from "../parts/waiting.tsx";
import type { Route } from "../session/route.ts";

type Detail = Exclude<Route, { name: "home" }>;

const READING = { block: "block", tx: "transaction", address: "address" };

const TX_ROWS = [
  ["Result", "8ch"],
  ["Block", "10ch"],
  ["Time", "24ch"],
  ["Fee", "12ch"],
  ["Compute used", "14ch"],
  ["Paid by", "20ch"],
  ["Signed by", "28ch"],
] as const;

const COMPUTE = { text: "Compute used", cls: "num" } as const;
const BLOCK_HEADS = ["#", "What it did", COMPUTE, "Transaction"];
const ADDRESS_HEADS = ["When", "What it did", "Transaction"];

function Body({ name, id }: { readonly name: Detail["name"]; readonly id: string }) {
  if (name === "tx") {
    return (
      <Section id={id} title="Details">
        <Panel>
          <dl className="kvs">
            {TX_ROWS.flatMap(([term, width]) => [
              <dt key={`name ${term}`}>{term}</dt>,
              <dd key={`value ${term}`}>
                <Sk width={width} />
              </dd>,
            ])}
          </dl>
        </Panel>
      </Section>
    );
  }
  return (
    <Section id={id} title="Transactions">
      <Panel>
        <SkRows heads={name === "block" ? BLOCK_HEADS : ADDRESS_HEADS} count={5} />
      </Panel>
    </Section>
  );
}

export function DetailWaiting({ route, title }: { route: Detail; title: string }) {
  const { from, firstSection } = useAround();
  const next = sectionIds(firstSection);
  const { name, arg } = route;
  return (
    <>
      <Heading title={title} />
      {name !== "block" && <IdLine id={arg} copyable={false} />}
      <Summary>
        <Sk width="94%" /> <Sk width="62%" />
        <span className="ex-waitline">
          <Wait>{`Reading the ${READING[name]} from ${from}…`}</Wait>
        </span>
      </Summary>
      <Body name={name} id={next()} />
    </>
  );
}
