import { Heading } from "../frame/Heading.tsx";
import { TERMINAL } from "./sections.ts";

export function LiveStory() {
  return (
    <>
      <Heading section={TERMINAL} />
      <p>
        <a href="/story/">The live story</a> runs a cast of characters on the model. The whole story
        is one account on the chain. It starts with a setup that says who is in the story, then each
        turn adds a question (<code>What does Ben say to Lily?</code>) and the model writes the
        answer. Since December 18 each question is one transaction on the model lane, and the answer
        is in a later block. Only the new words are computed, because the node keeps the
        model&apos;s memory of everything before (its key/value cache). The line is the
        answer&apos;s first quoted speech, or for the narrator its first sentences. Whatever the
        line doesn&apos;t use is taken back out of that account (Rewind), so the story the model
        reads holds only what viewers saw. Every third turn the narrator says what happens next.
        Every six turns, topics a character keeps bringing up become their likes, and each new
        chapter mentions them. The topics come from a list in <code>apps/api/story/cast.json</code>,
        no two characters share a like, and a like fades when they stop mentioning it. On this
        website it runs around the clock. The same driver runs on a server beside its own copy of
        Neuron Network, and the page streams its feed. It keeps one chain going for good: the server
        saves a snapshot of it every few minutes and archives old blocks, so it stays small, and the
        chain and the story carry on through restarts and updates. <code>npm run api</code> runs
        your own copy on your computer. If the live feed is ever down, the page replays a recorded
        session instead.
      </p>
      <p>
        The characters run on <a href="#smollm2">SmolLM2-360M-Instruct</a>. Every line on the feed
        is the model&apos;s own. An answer with no line in it, or one that repeats a recent line, is
        rewound and drawn again from the same place, up to three times; if there is no line after
        that, the turn passes with nothing shown. A chapter lasts 16 turns, then the story rewinds
        to the end of its setup and the next chapter starts from a new opening.
      </p>
    </>
  );
}
