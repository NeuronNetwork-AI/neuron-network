import { CopyButton } from "../chrome/CopyButton.tsx";
import { day } from "./dates.ts";
import { NameFields } from "./NameFields.tsx";
import type { Profile } from "./profile.ts";
import { shownName } from "./shownName.ts";
import type { NameForm } from "./useNameForm.ts";

type WhoPanelProps = {
  readonly profile: Profile | null;
  readonly isMine: boolean;
  readonly nameForm: NameForm;
  readonly onLeave: () => void;
};

function sinceText(since: string | null): string {
  const date = since && day(since);
  return date ? `Here since ${date}` : "";
}

function WalletLine({ profile }: { readonly profile: Profile }) {
  return (
    <p className="who__meta">
      <code>{profile.wallet}</code>
      <CopyButton text={profile.wallet} />
      <span>{sinceText(profile.since)}</span>
    </p>
  );
}

export function WhoPanel({ profile, isMine, nameForm, onLeave }: WhoPanelProps) {
  return (
    <section className="card panel who" aria-labelledby="who-h" hidden={!profile}>
      {profile && (
        <>
          <div className="who__top">
            <div className="who__id">
              <h2 className="who__name" id="who-h">
                {shownName(profile)}
              </h2>
              <WalletLine profile={profile} />
            </div>
            <button type="button" className="link" hidden={!isMine} onClick={onLeave}>
              Disconnect
            </button>
          </div>
          <NameFields form={nameForm} />
        </>
      )}
    </section>
  );
}
