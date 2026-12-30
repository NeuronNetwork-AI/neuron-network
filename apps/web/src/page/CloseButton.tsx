type CloseButtonProps = {
  readonly onClose: () => void;
};

export function CloseButton({ onClose }: CloseButtonProps) {
  return (
    <button type="button" className="dialog__close" aria-label="Close" onClick={onClose}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}
