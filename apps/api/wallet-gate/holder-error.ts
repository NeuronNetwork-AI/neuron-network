export class HolderError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryIn: number | undefined;

  constructor(code: string, status: number, message: string, retryIn?: number) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryIn = retryIn;
  }
}
