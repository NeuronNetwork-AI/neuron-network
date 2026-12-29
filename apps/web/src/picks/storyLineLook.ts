import type { StoryText } from "./sheet.ts";

export type StoryLineLook = {
  readonly className: string;
  readonly who: string;
  readonly words: string;
};

const STYLE_NAME = /^[a-z]+$/;

export function storyLineLook(text: StoryText, isBig: boolean): StoryLineLook {
  const { who, name, isNarration, line } = text;
  const size = isBig ? "s s--big" : "s";
  const speaker = STYLE_NAME.test(who) ? who : "narrator";
  return {
    className: `${size} w-${speaker}${isNarration ? " s--story" : ""}`,
    who: isNarration ? "Narrator" : name,
    words: isNarration ? line : `"${line}"`,
  };
}
