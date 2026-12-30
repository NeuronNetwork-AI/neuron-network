import { shareLinks } from "../../wallet/shareLinks.ts";
import { linkTo } from "./note.ts";
import type { NotePart } from "./note.ts";
import type { ReaderProfile, VisitLine } from "./readerProfile.ts";

const SOON_SECONDS = 90;

type Moment = {
  readonly name: string;
  readonly profile: ReaderProfile;
  readonly secondsUntilAgain: number;
};

function waitText(seconds: number): string {
  if (seconds < 60) return `about ${seconds} seconds`;
  if (seconds < SOON_SECONDS) return "about a minute";
  return `about ${Math.round(seconds / 60)} minutes`;
}

function inLine({ name, profile }: Moment): string {
  const { ahead, wait } = profile.visit;
  if (!ahead) return `${name} is next.`;
  const others = ahead === 1 ? "character is" : "characters are";
  const soon = wait ? `, ${waitText(wait)}` : "";
  return `${ahead} ${others} ahead of ${name}${soon}.`;
}

function canGoBack({ name, secondsUntilAgain }: Moment): string {
  if (secondsUntilAgain <= 0) return "";
  const wait =
    secondsUntilAgain < SOON_SECONDS ? "a minute" : `${Math.ceil(secondsUntilAgain / 60)} minutes`;
  return ` ${name} can go back in ${wait}.`;
}

const lineBy = (lines: readonly VisitLine[], who: string) => lines.find((line) => line.who === who);

function stayingNews({ name, profile }: Moment): string {
  const said = lineBy((profile.visit.lines ?? []).toReversed(), name);
  if (said) return `${name} is still in the story. ${name}'s latest line was "${said.line}"`;
  return `${name} is in the story and keeps talking with the friends.`;
}

function visitedNews(moment: Moment): string {
  const { name, profile } = moment;
  const { isStaying, lines, was } = profile.visit;
  if (isStaying) return stayingNews(moment);
  if (!lines) return `${name} hasn't been in the story yet.`;
  const then = was ?? name;
  const own = lineBy(lines, then);
  if (own) return `${then} was in the story and said, "${own.line}"${canGoBack(moment)}`;
  return `${then} came into the story and had nothing to say this time.${canGoBack(moment)}`;
}

function withShare(news: string, { profile }: Moment, origin: string): readonly NotePart[] {
  const { isStaying, lines } = profile.visit;
  const hasBeenIn = isStaying || lines !== null;
  const links = hasBeenIn && profile.share ? shareLinks(profile.share, origin) : null;
  return links ? [news, " ", linkTo("Share it on X", links.postOnX, true)] : [news];
}

export function characterNews(
  profile: ReaderProfile | null,
  secondsUntilAgain: number,
  origin: string,
): readonly NotePart[] {
  const name = profile?.character?.name;
  if (!profile || name === undefined) return [];
  const { state, isStaying } = profile.visit;
  if (state === "now" && !isStaying) return [`${name} is in the story now.`];
  const moment = { name, profile, secondsUntilAgain };
  if (state === "waiting") return [inLine(moment)];
  return withShare(visitedNews(moment), moment, origin);
}
