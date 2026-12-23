export class RpcError extends Error {
  readonly code: number;

  constructor(message: string, code: number) {
    super(message);
    this.code = code;
  }
}

export class Unreachable extends Error {}

export class Missing extends Error {
  readonly offeredBlock: number | null;

  constructor(message: string, offeredBlock: number | null = null) {
    super(message);
    this.offeredBlock = offeredBlock;
  }
}

export class Stale extends Error {}

export function unanswered(error: unknown): boolean {
  if (error instanceof Unreachable) return true;
  return error instanceof RpcError && (error.code > 0 || error.code === -1);
}

export function methodMissing(error: unknown): boolean {
  if (!(error instanceof RpcError)) return false;
  return error.code === -32601 || /not found|unsupported|unknown method/i.test(error.message);
}
