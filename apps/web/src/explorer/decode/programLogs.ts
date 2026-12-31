export type LogLine = { readonly program: string | undefined; readonly line: string };

export function programLogs(logs: readonly string[]): LogLine[] {
  const stack: string[] = [];
  const lines: LogLine[] = [];
  for (const line of logs) {
    const invoked = /^Program (\w+) invoke \[\d+\]/.exec(line)?.[1];
    if (invoked !== undefined) stack.push(invoked);
    else if (/^Program \w+ (success|failed)/.test(line)) stack.pop();
    else lines.push({ program: stack.at(-1), line });
  }
  return lines;
}
