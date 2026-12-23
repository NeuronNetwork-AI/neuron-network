import type { ComponentType } from "react";

const BACKTICKED = /`([^`]+)`/;

type DocTextProps = {
  readonly text: string;
  readonly Code: ComponentType<{ readonly name: string }>;
};

export function DocText({ text, Code }: DocTextProps) {
  return text
    .split(BACKTICKED)
    .map((part, index) => (index % 2 === 1 ? <Code key={index} name={part} /> : part));
}
