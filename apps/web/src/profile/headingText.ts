export type HeadingText = {
  readonly title: string;
  readonly beforeStory: string;
  readonly afterStory: string;
};

export const OWN_HEADING: HeadingText = {
  title: "Your profile",
  beforeStory: "This page shows your character in the ",
  afterStory: ", and what you have done there.",
};

export const READER_HEADING: HeadingText = {
  title: "Reader profile",
  beforeStory: "This page shows a reader's character in the ",
  afterStory: ", and what they have done there.",
};
