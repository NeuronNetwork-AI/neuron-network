type InlineCodeProps = {
  readonly name: string;
};

export function InlineCode({ name }: InlineCodeProps) {
  return <code>{name}</code>;
}
