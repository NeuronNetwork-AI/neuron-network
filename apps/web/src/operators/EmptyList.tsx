type EmptyListProps = {
  readonly isShown: boolean;
  readonly onJoin: () => void;
};

export function EmptyList({ isShown, onJoin }: EmptyListProps) {
  return (
    <div className="empty" hidden={!isShown}>
      <p className="empty__h">Nobody runs part of the network yet.</p>
      <p className="empty__p">
        {
          "Be the first: write the model's answers on a graphics card, or keep a copy of the chain and check it on any computer."
        }
      </p>
      <button type="button" className="btn btn--secondary" onClick={onJoin}>
        Join the network
      </button>
    </div>
  );
}
