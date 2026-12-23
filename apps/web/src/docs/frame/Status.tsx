type StatusProps = {
  readonly kind: "built" | "local" | "planned";
  readonly children: string;
};

export function Status({ kind, children }: StatusProps) {
  return <span className={`status status--${kind}`}>{children}</span>;
}
