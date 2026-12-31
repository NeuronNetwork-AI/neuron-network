type EmptyListProps = {
  readonly isShown: boolean;
  readonly onJoin: () => void;
};

export function EmptyList({ isShown, onJoin }: EmptyListProps) {
  return (
    <div className="empty" hidden={!isShown}>
      <p className="empty__h">No operators are listed yet.</p>
      <p className="empty__p">
        {
          "You can write the model's answers with a graphics card, or keep a copy of the chain and check it on any computer."
        }
      </p>
      <button type="button" className="btn btn--secondary" onClick={onJoin}>
        Join the network
      </button>
    </div>
  );
}
