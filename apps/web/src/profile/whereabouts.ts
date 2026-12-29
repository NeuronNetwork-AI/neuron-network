import type { Profile, Visit } from "./profile.ts";

type Subject = {
  readonly name: string;
  readonly isMine: boolean;
};

const SOON_SECONDS = 90;

function inTheStory({ name, isMine }: Subject, isStaying: boolean): string {
  if (!isStaying) return `${name} is in the story now.`;
  const staying = `${name} is in the story and keeps talking with the friends.`;
  return isMine ? `${staying} You can change it on the story page.` : staying;
}

function inLine({ name }: Subject, ahead: number): string {
  return ahead
    ? `${name} is waiting to go into the story, with ${ahead} ahead.`
    : `${name} is next to go into the story.`;
}

function neverVisited({ name, isMine }: Subject): string {
  const never = `${name} hasn't been in the story yet.`;
  return isMine ? `${never} You send it in from the story page.` : never;
}

function canGoBack({ name }: Subject, seconds: number): string {
  if (seconds <= 0) return `You send ${name} back in, or change it, on the story page.`;
  const wait = seconds < SOON_SECONDS ? "a minute" : `${Math.ceil(seconds / 60)} minutes`;
  return `${name} was just in the story and can go back in ${wait}. You can change it on the story page.`;
}

function outOfTheStory(subject: Subject, visits: number, secondsUntilAgain: number): string {
  if (!visits) return neverVisited(subject);
  return subject.isMine ? canGoBack(subject, secondsUntilAgain) : "";
}

function forVisit(subject: Subject, visit: Visit, visits: number): string {
  switch (visit.kind) {
    case "now":
      return inTheStory(subject, visit.isStaying);
    case "waiting":
      return inLine(subject, visit.ahead);
    case "idle":
      return outOfTheStory(subject, visits, visit.secondsUntilAgain);
  }
}

export function whereabouts(profile: Profile, isMine: boolean): string {
  const { character, visit, counts } = profile;
  if (!character)
    return isMine ? "It takes a name and three picks, and then it goes into the live story." : "";
  return forVisit({ name: character.name, isMine }, visit, counts.visits);
}
