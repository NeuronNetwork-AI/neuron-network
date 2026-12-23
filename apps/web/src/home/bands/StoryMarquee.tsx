import { memo } from "react";
import { BAND_SEEDS } from "../story/seedLines.ts";

export const StoryMarquee = memo(function StoryMarquee() {
  return (
    <div className="marquee marquee--story" data-marquee-live="" data-speed="55" aria-hidden="true">
      <div className="marquee__track">
        {BAND_SEEDS.map(({ tone, name, text }) => (
          <span key={text} className={`mq-line ${tone}`}>
            <b>{name}</b>
            {text}
          </span>
        ))}
      </div>
    </div>
  );
});
