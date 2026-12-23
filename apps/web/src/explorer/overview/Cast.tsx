import { plural, shortened } from "../format/numbers.ts";
import type { LiveChain } from "../live/liveChain.ts";
import type { CastMember } from "../live/parseInfo.ts";
import { addressHref } from "../parts/links.tsx";

function linesOf(chain: LiveChain, member: CastMember): string {
  if (chain.turnsOnChain !== undefined && member.linesOnChain !== undefined) {
    return `${plural(member.linesOnChain, "line")} on this chain`;
  }
  return `${plural(member.lines, "line")} so far`;
}

function whereOf({ lane, shared }: LiveChain): string {
  if (lane) return "the story's conversation";
  return shared ? "the story session" : "session";
}

type CardProps = { chain: LiveChain; member: CastMember; isWriting: boolean };

function Card({ chain, member, isWriting }: CardProps) {
  const said = chain.turns.find((turn) => turn.who === member.id);
  return (
    <a className="ex-card" href={addressHref(member.session)}>
      <span className="ex-card__k">
        {member.name}
        {isWriting && (
          <>
            {" "}
            <span className="pill pill--now">writing</span>
          </>
        )}
      </span>
      <strong>{linesOf(chain, member)}</strong>
      {said && <span className="ex-card__said">{said.line}</span>}
      <span className="mono">{`${whereOf(chain)} ${shortened(member.session, 4)}`}</span>
    </a>
  );
}

export function Cast({ chain, writer }: { chain: LiveChain; writer: CastMember | undefined }) {
  return chain.cast.map((member) => (
    <Card key={member.id} chain={chain} member={member} isWriting={writer?.id === member.id} />
  ));
}
