import type { ProfileAnswer } from "./loadProfile.ts";
import type { Profile } from "./profile.ts";
import type { ProfileLink } from "./profileLink.ts";

export type Waiting = {
  readonly kind: "waiting";
  readonly text: string;
  readonly canRetry: boolean;
  readonly canJoin: boolean;
};

export type ProfileView =
  | { readonly kind: "start" | "loading" }
  | Waiting
  | { readonly kind: "profile"; readonly profile: Profile; readonly isMine: boolean };

export type ViewSources = {
  readonly link: ProfileLink;
  readonly me: string | null;
  readonly isResumeOver: boolean;
  readonly answer: ProfileAnswer | null;
};

function waiting(text: string): Waiting {
  return { kind: "waiting", text, canRetry: false, canJoin: false };
}

export function shownWallet(link: ProfileLink, me: string | null): string | null {
  if (link.kind === "theirs") return link.address;
  return link.kind === "own" ? me : null;
}

function noProfile(isMine: boolean): Waiting {
  if (!isMine) return waiting("That wallet has no profile here yet.");
  const text = "This wallet has no profile yet. It starts when you make your character.";
  return { ...waiting(text), canJoin: true };
}

function viewOfAnswer(answer: ProfileAnswer, isMine: boolean): ProfileView {
  switch (answer.kind) {
    case "found":
      return { kind: "profile", profile: answer.profile, isMine };
    case "none":
      return noProfile(isMine);
    case "closed":
      return waiting("Profiles aren't open right now. The story itself is still running.");
    case "failed":
      return {
        ...waiting("The profile didn't load, because the server didn't answer."),
        canRetry: true,
      };
  }
}

export function profileView({ link, me, isResumeOver, answer }: ViewSources): ProfileView {
  if (link.kind === "broken") return waiting("That link doesn't hold a Solana wallet address.");
  const wallet = shownWallet(link, me);
  if (!wallet) {
    return { kind: link.kind === "own" && isResumeOver ? "start" : "loading" };
  }
  return answer ? viewOfAnswer(answer, me === wallet) : { kind: "loading" };
}
