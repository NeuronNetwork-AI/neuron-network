import type { StoryText } from "./sheet.ts";
import { storyLineLook } from "./storyLineLook.ts";

type StoryLineProps = {
  readonly text: StoryText;
  readonly isBig?: boolean;
};

export function StoryLine({ text, isBig = false }: StoryLineProps) {
  const look = storyLineLook(text, isBig);
  return (
    <p className={look.className}>
      <span className="s__who">{look.who}</span>
      <span className="s__body">{look.words}</span>
    </p>
  );
}
