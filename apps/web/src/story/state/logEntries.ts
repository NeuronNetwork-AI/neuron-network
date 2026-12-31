export type NoteStyle = "note" | "note note--tech" | "chapter";

export type NoteEntry = {
  readonly kind: "note";
  readonly key: number;
  readonly style: NoteStyle;
  readonly text: string;
};

export type AskerEntry = {
  readonly kind: "asker";
  readonly key: number;
  readonly who: string;
  readonly wallet: string | null;
  readonly body: string;
  readonly isNew: boolean;
};

export type LineMeta = {
  readonly n: number;
  readonly tokens: number;
  readonly stepTxs: number;
  readonly firstSlot: number;
  readonly lastSlot: number;
  readonly answerSlot: number | null;
  readonly session: string | null;
  readonly isLinked: boolean;
};

export type Work = {
  readonly text: string;
  readonly isGone: boolean;
};

export type LineEntry = {
  readonly kind: "line";
  readonly key: number;
  readonly isStory: boolean;
  readonly isSpeech: boolean;
  readonly voice: string;
  readonly name: string;
  readonly title: string | null;
  readonly isNew: boolean;
  readonly phase: "writing" | "done" | "passed";
  readonly raw: string;
  readonly body: string;
  readonly txs: number;
  readonly work: Work | null;
  readonly meta: LineMeta | null;
};

export type LogEntry = NoteEntry | AskerEntry | LineEntry;

type Unkeyed<Entry> = Entry extends LogEntry ? Omit<Entry, "key"> : never;

export type NewEntry = Unkeyed<LogEntry>;

export const note = (text: string, style: NoteStyle = "note"): NewEntry => ({
  kind: "note",
  style,
  text,
});
