import { CharacterPanel } from "./CharacterPanel.tsx";
import { NextPanel } from "./NextPanel.tsx";
import type { ProfileView } from "./profileView.ts";
import { PublicNote } from "./PublicNote.tsx";
import { latestQuestions } from "./questionText.ts";
import { QuestionsPanel } from "./QuestionsPanel.tsx";
import { StatsPanel } from "./StatsPanel.tsx";
import type { NameForm } from "./useNameForm.ts";
import { WhoPanel } from "./WhoPanel.tsx";

type ProfilePanelsProps = {
  readonly view: ProfileView;
  readonly nameForm: NameForm;
  readonly onLeave: () => void;
};

function offersNextSteps(view: ProfileView): boolean {
  return view.kind === "profile" || (view.kind === "waiting" && !view.canRetry);
}

export function ProfilePanels({ view, nameForm, onLeave }: ProfilePanelsProps) {
  const profile = view.kind === "profile" ? view.profile : null;
  const isMine = view.kind === "profile" && view.isMine;
  return (
    <>
      <WhoPanel profile={profile} isMine={isMine} nameForm={nameForm} onLeave={onLeave} />
      <CharacterPanel profile={profile} isMine={isMine} />
      <StatsPanel profile={profile} isMine={isMine} />
      <QuestionsPanel questions={profile ? latestQuestions(profile.questions) : []} />
      <NextPanel hidden={!offersNextSteps(view)} offersJoining={profile !== null && !isMine} />
      <PublicNote hidden={!profile} />
    </>
  );
}
