import type { SheetLine } from "./sheet.ts";
import { StoryLine } from "./StoryLine.tsx";

function NoLine() {
  return (
    <p className="s s--big">
      <span className="s__who" />
      <span className="s__body" />
    </p>
  );
}

export function LineShown({ line }: { readonly line: SheetLine | undefined }) {
  const before = line ? line.before : [];
  return (
    <>
      <div className="before" hidden={line !== undefined && before.length === 0}>
        <p className="caption">The story so far</p>
        <div>
          {before.map((text, index) => (
            <StoryLine key={index} text={text} />
          ))}
        </div>
      </div>
      <div className="asked">
        <p className="caption">The model was asked</p>
        <p className="asked__q">{line?.question}</p>
      </div>
      <div className="wrote">
        <p className="caption">It wrote</p>
        {line ? <StoryLine text={line} isBig /> : <NoLine />}
        <p className="exact" hidden={!line?.exact}>
          Its exact words: <span>{line?.exact}</span>
        </p>
      </div>
    </>
  );
}
