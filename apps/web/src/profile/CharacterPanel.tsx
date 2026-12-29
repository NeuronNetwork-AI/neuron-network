import type { Profile } from "./profile.ts";
import { SaidLines } from "./SaidLines.tsx";
import { whereabouts } from "./whereabouts.ts";

type CharacterPanelProps = {
  readonly profile: Profile | null;
  readonly isMine: boolean;
};

function storyLink({ character, visit }: Profile) {
  if (!character) return { text: "Put your character in the story", href: "/story/#character" };
  return visit.kind === "idle"
    ? { text: "Go to the story page", href: "/story/#character" }
    : { text: `Watch ${character.name} in the story`, href: "/story/" };
}

function CharacterLine({ profile, isMine }: { profile: Profile; isMine: boolean }) {
  const { character } = profile;
  if (character) {
    return (
      <p className="char">
        <b>{character.name}</b> is {character.about}.
      </p>
    );
  }
  return (
    <p className="char">
      {isMine ? "You haven't made a character yet." : "This reader hasn't made a character yet."}
    </p>
  );
}

function CharacterDetails({ profile, isMine }: { profile: Profile; isMine: boolean }) {
  const { text, href } = storyLink(profile);
  return (
    <>
      <CharacterLine profile={profile} isMine={isMine} />
      <p className="panel__lede">{whereabouts(profile, isMine)}</p>
      <div className="panel__row" hidden={!isMine}>
        <a className="btn btn--primary" href={href}>
          {text}
        </a>
      </div>
      <SaidLines lines={profile.lines} share={isMine ? profile.share : null} />
    </>
  );
}

export function CharacterPanel({ profile, isMine }: CharacterPanelProps) {
  return (
    <section className="card panel" aria-labelledby="char-h" hidden={!profile}>
      <h2 className="caption" id="char-h">
        Character
      </h2>
      {profile && <CharacterDetails profile={profile} isMine={isMine} />}
    </section>
  );
}
