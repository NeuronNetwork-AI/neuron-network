const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const DIGITS: ReadonlyMap<string, number> = new Map(Array.from(ALPHABET, (digit, i) => [digit, i]));
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;
const LONGEST_DECODED = 32_768;

export function isBase58(text: string): boolean {
  return BASE58.test(text);
}

function leading<Item>(items: ArrayLike<Item>, zero: Item): number {
  let count = 0;
  while (count < items.length && items[count] === zero) count++;
  return count;
}

function convert(digits: Iterable<number>, from: number, to: number): number[] {
  const out: number[] = [];
  for (const digit of digits) {
    let carry = digit;
    for (const [i, held] of out.entries()) {
      carry += held * from;
      out[i] = carry % to;
      carry = Math.floor(carry / to);
    }
    for (; carry > 0; carry = Math.floor(carry / to)) out.push(carry % to);
  }
  return out;
}

export function decodeBase58(text: string): Uint8Array<ArrayBuffer> | null {
  if (text.length > LONGEST_DECODED || (text !== "" && !isBase58(text))) return null;
  const zeros = leading(text, "1");
  const digits = Array.from(text.slice(zeros), (digit) => DIGITS.get(digit) ?? 0);
  const bytes = convert(digits, 58, 256).reverse();
  const out = new Uint8Array(zeros + bytes.length);
  out.set(bytes, zeros);
  return out;
}

export function encodeBase58(bytes: Uint8Array): string {
  const zeros = leading(bytes, 0);
  const digits = convert(bytes.subarray(zeros), 256, 58).reverse();
  return "1".repeat(zeros) + digits.map((digit) => ALPHABET.charAt(digit)).join("");
}
