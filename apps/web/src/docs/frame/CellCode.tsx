import { Fragment } from "react";

type CellCodeProps = {
  readonly name: string;
};

export function CellCode({ name }: CellCodeProps) {
  const parts = name.split("_");
  return (
    <code>
      {parts.map((part, index) => {
        const isLast = index === parts.length - 1;
        return (
          <Fragment key={`${index}-${part}`}>
            {isLast ? part : `${part}_`}
            {!isLast && <wbr />}
          </Fragment>
        );
      })}
    </code>
  );
}
