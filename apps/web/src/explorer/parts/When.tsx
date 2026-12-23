import { ago, localTime } from "../format/time.ts";
import { useAround } from "./surroundings.ts";

export function When({ unix }: { readonly unix: number | undefined }) {
  const { drawnAt } = useAround();
  if (!unix) return "—";
  return <span title={localTime(unix)}>{ago(unix, drawnAt)}</span>;
}

export function FullTime({ unix }: { readonly unix: number | undefined }) {
  if (!unix) return "—";
  return (
    <>
      <When unix={unix} /> <span className="muted">{localTime(unix)}</span>
    </>
  );
}
