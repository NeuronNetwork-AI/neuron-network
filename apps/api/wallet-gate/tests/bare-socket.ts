export class BareSocket {
  declare onopen: () => void;
  declare onmessage: (event: { data: string }) => void;
  declare onclose: () => void;
  declare onerror: () => void;
  send(_text: string): void {}
  close(): void {}
}
