export class Unreadable extends Error {
  constructor(what: string) {
    super(`can't read this ${what}`);
  }
}

export function readable<Result>(result: Result | null, what: string): Result {
  if (result === null) throw new Unreadable(what);
  return result;
}
