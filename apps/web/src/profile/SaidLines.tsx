import type { CharacterShare } from "../wallet/shareLinks.ts";
import { dayAndTime } from "./dates.ts";
import { latestVisits, voiceClass } from "./latestVisits.ts";
import type { ShownVisit } from "./latestVisits.ts";
import type { StoryLine } from "./profile.ts";
import { ShareRow } from "./ShareRow.tsx";

type SaidLinesProps = {
  readonly lines: readonly StoryLine[];
  readonly share: CharacterShare | null;
};

type VisitBoxProps = {
  readonly visit: ShownVisit;
  readonly isDated: boolean;
  readonly share: CharacterShare | null;
};

function VisitBox({ visit, isDated, share }: VisitBoxProps) {
  const when = isDated && visit.at ? dayAndTime(visit.at) : "";
  return (
    <div className="visit">
      {when && <p className="visit__when">{when}</p>}
      {visit.lines.map((line, index) => (
        <p key={index} className={voiceClass(line.who)}>
          <span className="s__who">{line.who ?? "Narrator"}</span>
          <span className="s__body">{line.line}</span>
        </p>
      ))}
      {share && <ShareRow share={share} />}
    </div>
  );
}

export function SaidLines({ lines, share }: SaidLinesProps) {
  const visits = latestVisits(lines);
  return (
    <div className="said" hidden={visits.length === 0}>
      <h3 className="caption">In the story</h3>
      <div>
        {visits.map((visit, index) => (
          <VisitBox
            key={index}
            visit={visit}
            isDated={visits.length > 1}
            share={index === 0 ? share : null}
          />
        ))}
      </div>
    </div>
  );
}
