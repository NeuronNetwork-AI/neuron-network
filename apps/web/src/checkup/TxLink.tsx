type TxLinkProps = {
  readonly sig: string;
  readonly text?: string;
};

export function TxLink({ sig, text = "View the transaction" }: TxLinkProps) {
  return (
    <a
      className="cu__ext"
      href={`https://explorer.solana.com/tx/${encodeURIComponent(sig)}`}
      target="_blank"
      rel="noopener"
    >
      {text}
      <span aria-hidden="true"> ↗</span>
    </a>
  );
}
