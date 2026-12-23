import { Fragment } from "react";

export type MarqueeWord = { readonly text: string; readonly isOutline?: boolean };

type MarqueeProps = {
  readonly kind: "statement" | "pink" | "footer";
  readonly speed: number;
  readonly direction?: 1;
  readonly words: readonly MarqueeWord[];
};

export function Marquee({ kind, speed, direction, words }: MarqueeProps) {
  return (
    <div
      className={`marquee marquee--${kind}`}
      data-marquee=""
      data-speed={speed}
      data-dir={direction}
      aria-hidden="true"
    >
      <div className="marquee__track">
        <div className="marquee__group">
          {words.map(({ text, isOutline }) => (
            <Fragment key={text}>
              <span className={isOutline ? "is-outline" : undefined}>{text}</span>
              <img
                className="marquee__mark"
                src="/brand/neuron-mark.png"
                width="215"
                height="202"
                alt=""
              />
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}
