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

function isTogether({ lane, shared }: LiveChain): boolean {
  return Boolean(lane) || Boolean(shared);
}

type CardProps = { chain: LiveChain; member: CastMember; isWriting: boolean };

function Card({ chain, member, isWriting }: CardProps) {
  const said = chain.turns.find((turn) => turn.who === member.id);
  return (
    <a className="ex-card" href={member.session && addressHref(member.session)}>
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
      {member.session && !isTogether(chain) && (
        <span className="mono">{`session ${shortened(member.session, 4)}`}</span>
      )}
    </a>
  );
}

export function Cast({ chain, writer }: { chain: LiveChain; writer: CastMember | undefined }) {
  return chain.cast.map((member) => (
    <Card key={member.id} chain={chain} member={member} isWriting={writer?.id === member.id} />
  ));
}
