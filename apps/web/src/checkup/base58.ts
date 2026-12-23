import { isAddress as looksLikeAddress } from "../wallet/address.ts";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const DIGIT_OF = new Map(Array.from(ALPHABET, (character, digit) => [character, digit] as const));
const BYTE = 256;
const BASE = 58;
const ADDRESS_BYTES = 32;

function changeBase(digits: Iterable<number>, fromBase: number, toBase: number): number[] {
  const lowestFirst: number[] = [];
  for (const digit of digits) {
    let carry = digit;
    lowestFirst.forEach((value, place) => {
      carry += value * fromBase;
      lowestFirst[place] = carry % toBase;
      carry = Math.floor(carry / toBase);
    });
    while (carry) {
      lowestFirst.push(carry % toBase);
      carry = Math.floor(carry / toBase);
    }
  }
  return lowestFirst.reverse();
}

function leadingCount<Item>(items: ArrayLike<Item>, zero: Item): number {
  let count = 0;
  while (count < items.length && items[count] === zero) count += 1;
  return count;
}

function digitOf(character: string): number {
  const digit = DIGIT_OF.get(character);
  if (digit === undefined) throw new Error("not base58");
  return digit;
}

export function decode(text: string): Uint8Array {
  const zeros = leadingCount(text, "1");
  const digits = Array.from({ length: text.length - zeros }, (_, at) =>
    digitOf(text.charAt(zeros + at)),
  );
  return Uint8Array.from([...Array<number>(zeros).fill(0), ...changeBase(digits, BASE, BYTE)]);
}

export function encode(bytes: Uint8Array): string {
  const zeros = leadingCount(bytes, 0);
  const digits = changeBase(bytes.subarray(zeros), BYTE, BASE);
  return "1".repeat(zeros) + digits.map((digit) => ALPHABET.charAt(digit)).join("");
}

export function isAddress(text: string): boolean {
  return looksLikeAddress(text) && decode(text).length === ADDRESS_BYTES;
}
