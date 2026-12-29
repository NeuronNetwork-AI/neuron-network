export type Arrowhead = {
  readonly id: string;
  readonly tone: string;
};

type Ends = {
  readonly tone: string;
  readonly start?: string;
  readonly end?: string;
};

type Box = {
  readonly shape: "box";
  readonly tone: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
};

type Words = {
  readonly shape: "text";
  readonly tone: string;
  readonly x: number;
  readonly y: number;
  readonly words: string;
  readonly anchor?: "middle" | "end";
};

type Line = Ends & {
  readonly shape: "line";
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
};

type Path = Ends & {
  readonly shape: "path";
  readonly d: string;
};

export type Part = Box | Words | Line | Path;

export type Drawing = {
  readonly viewBox: string;
  readonly label: string;
  readonly arrowheads: readonly Arrowhead[];
  readonly parts: readonly Part[];
};
