export function ago(unix: number, nowMs: number): string {
  if (!unix) return "";
  const seconds = Math.max(0, Math.round(nowMs / 1000 - unix));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

export function localTime(unix: number): string {
  return new Date(unix * 1000).toLocaleString();
}
