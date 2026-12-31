type IconProps = {
  readonly name: string;
  readonly className?: string;
};

export function Icon({ name, className }: IconProps) {
  return (
    <svg aria-hidden="true" className={className}>
      <use href={`#i-${name}`} />
    </svg>
  );
}
