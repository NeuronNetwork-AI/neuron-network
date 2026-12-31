import type { Bytes } from "../bytes.ts";
import { joinBytes, textBytes } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";

const REQUEST = 0;
const ANSWER = 1;
const SMALLEST = 1024;
const SHORT = 64;
const MIDDLE = 16_384;
const LENGTH_BITS = 0x3f;
const NOTHING = new Uint8Array(0);

export type Request = { readonly path: string; readonly authorization: string; readonly body: string };
export type Answer = { readonly status: number; readonly text: string };

function numberAs(value: number): Bytes {
  if (value < SHORT) return Uint8Array.of(value);
  const isMiddle = value < MIDDLE;
  const written = new DataView(new ArrayBuffer(isMiddle ? 2 : 4));
  if (isMiddle) written.setUint16(0, value | 0x4000);
  else written.setUint32(0, value | 0x8000_0000);
  return new Uint8Array(written.buffer);
}

const part = (content: Uint8Array): Bytes => joinBytes(numberAs(content.length), content);
const text = (words: string): Bytes => part(textBytes(words));

function padded(message: Bytes): Bytes {
  let size = SMALLEST;
  while (size < message.length) size *= 2;
  const whole = new Uint8Array(size);
  whole.set(message);
  return whole;
}

export function writeRequest({ path, authorization, body }: Request): Bytes {
  const fields = authorization === "" ? NOTHING : joinBytes(text("authorization"), text(authorization));
  return padded(joinBytes(numberAs(REQUEST), text("POST"), text("https"), text(""), text(path), part(fields), text(body)));
}

export const writeAnswer = ({ status, text: said }: Answer): Bytes => padded(joinBytes(numberAs(ANSWER), numberAs(status), part(NOTHING), text(said)));

class Reader {
  readonly #message: Bytes;
  #at = 0;

  constructor(message: Bytes) {
    this.#message = message;
  }

  get isAtEnd(): boolean {
    return this.#at >= this.#message.length;
  }

  number(): number {
    const first = this.#take(1)[0] ?? 0;
    const more = this.#take(2 ** (first >> 6) - 1);
    return more.reduce((value, byte) => value * 256 + byte, first & LENGTH_BITS);
  }

  part(): Bytes {
    return this.isAtEnd ? NOTHING : this.#take(this.number());
  }

  text(): string {
    return new TextDecoder().decode(this.part());
  }

  #take(length: number): Bytes {
    const end = this.#at + length;
    if (end > this.#message.length) throw new PrivateQuestionError("damaged");
    const taken = this.#message.slice(this.#at, end);
    this.#at = end;
    return taken;
  }
}

function fieldsIn(section: Bytes): Map<string, string> {
  const [reader, fields] = [new Reader(section), new Map<string, string>()];
  while (!reader.isAtEnd) fields.set(reader.text(), reader.text());
  return fields;
}

function readerOf(message: Bytes, kind: typeof REQUEST | typeof ANSWER): Reader {
  const reader = new Reader(message);
  if (reader.number() !== kind) throw new PrivateQuestionError("damaged");
  return reader;
}

export function readRequest(message: Bytes): Request {
  const reader = readerOf(message, REQUEST);
  const [, , , path] = [reader.text(), reader.text(), reader.text(), reader.text()];
  const authorization = fieldsIn(reader.part()).get("authorization") ?? "";
  return { path, authorization, body: reader.text() };
}

export function readAnswer(message: Bytes): Answer {
  const reader = readerOf(message, ANSWER);
  const status = reader.number();
  reader.part();
  return { status, text: reader.text() };
}
