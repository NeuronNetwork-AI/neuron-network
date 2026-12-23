// Wallet check-up: the one transaction the page asks a wallet to sign. It takes back
// permissions someone else holds over the wallet's own token accounts: one Revoke from the
// token program per account, and nothing else. It moves no tokens and no SOL, and gives no
// new permission. Written out by hand rather than with a library, so what the page signs is
// all here to read. A browser loads it as a script (window.NeuronCheckupFix), Node requires it
// (apps/checkup/server.cjs checks addresses with it; apps/checkup/checkup.test.cjs compares what it
// builds with @solana/web3.js and runs it on a local validator).
//
// The transaction is a legacy one (no address lookup tables):
//   signatures   1 slot of 64 zero bytes, for the wallet to fill in
//   header       1 signer (the wallet, which pays the fee), 0 read-only signers,
//                and the token programs as the read-only accounts that don't sign
//   accounts     the wallet, the token accounts, the token programs
//   blockhash    a recent one from mainnet (the server's /checkup/blockhash)
//   instructions Revoke for each account: the token program, accounts [the token account
//                (writable), the wallet (signer)], data [5]
(function (root) {
  "use strict";

  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const INDEX = new Map([...ALPHABET].map((c, i) => [c, i]));

  /** Base58 text to bytes; throws on a character that isn't base58. Each leading "1" is a
   *  zero byte. */
  function decode(text) {
    const s = String(text);
    let zeros = 0;
    while (zeros < s.length && s[zeros] === "1") zeros++;
    const bytes = []; // the number, least significant byte first
    for (let k = zeros; k < s.length; k++) {
      let carry = INDEX.get(s[k]);
      if (carry === undefined) throw new Error("not base58");
      for (let i = 0; i < bytes.length; i++) {
        carry += bytes[i] * 58;
        bytes[i] = carry & 0xff;
        carry >>= 8;
      }
      while (carry) {
        bytes.push(carry & 0xff);
        carry >>= 8;
      }
    }
    return Uint8Array.from([...new Array(zeros).fill(0), ...bytes.reverse()]);
  }

  /** Bytes to base58 text. Each leading zero byte is a "1". */
  function encode(bytes) {
    let zeros = 0;
    while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
    const digits = []; // least significant first
    for (let k = zeros; k < bytes.length; k++) {
      let carry = bytes[k];
      for (let i = 0; i < digits.length; i++) {
        carry += digits[i] << 8;
        digits[i] = carry % 58;
        carry = (carry / 58) | 0;
      }
      while (carry) {
        digits.push(carry % 58);
        carry = (carry / 58) | 0;
      }
    }
    return "1".repeat(zeros) + digits.reverse().map((d) => ALPHABET[d]).join("");
  }

  /** Whether `text` is a Solana address: base58 for exactly 32 bytes. */
  function isAddress(text) {
    if (typeof text !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return false;
    try {
      return decode(text).length === 32;
    } catch (_) {
      return false;
    }
  }

  const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
  /** The token program's Revoke instruction. */
  const REVOKE = 5;
  /** Revokes in one transaction: each adds a 32-byte account and a 6-byte instruction, and a
   *  transaction holds 1,232 bytes, so 25 would fit; 20 leaves room. */
  const PER_TRANSACTION = 20;

  /** compact-u16, the length prefix Solana's transactions use. */
  function compact(n) {
    const out = [];
    for (;;) {
      let b = n & 0x7f;
      n >>= 7;
      if (n) b |= 0x80;
      out.push(b);
      if (!n) return out;
    }
  }

  /** The message of a transaction that revokes the approval on each of `accounts` ([{
   *  account, program }], the wallet's own token accounts), signed and paid for by `owner`. */
  function revokeMessage(owner, accounts, blockhash) {
    if (!isAddress(owner)) throw new Error("owner isn't an address");
    if (!accounts.length || accounts.length > PER_TRANSACTION) throw new Error(`1 to ${PER_TRANSACTION} accounts in one transaction`);
    const programs = [];
    const seen = new Set([owner]);
    for (const a of accounts) {
      if (a.program !== TOKEN && a.program !== TOKEN_2022) throw new Error("not a token program");
      if (!isAddress(a.account)) throw new Error("account isn't an address");
      if (seen.has(a.account)) throw new Error("an account is named twice");
      seen.add(a.account);
      if (!programs.includes(a.program)) programs.push(a.program);
    }
    const keys = [owner, ...accounts.map((a) => a.account), ...programs];
    const hash = decode(blockhash);
    if (hash.length !== 32) throw new Error("blockhash isn't 32 bytes");
    const bytes = [1, 0, programs.length, ...compact(keys.length)];
    for (const k of keys) bytes.push(...decode(k));
    bytes.push(...hash, ...compact(accounts.length));
    accounts.forEach((a, i) => {
      bytes.push(keys.indexOf(a.program), ...compact(2), 1 + i, 0, ...compact(1), REVOKE);
    });
    return Uint8Array.from(bytes);
  }

  /** A transaction around `message`, with one empty signature for the wallet to fill in. */
  function unsigned(message) {
    const out = new Uint8Array(1 + 64 + message.length);
    out[0] = 1;
    out.set(message, 65);
    return out;
  }

  /** The transactions that revoke every approval in `accounts`, at most PER_TRANSACTION each. */
  function revokeTransactions(owner, accounts, blockhash) {
    const out = [];
    for (let i = 0; i < accounts.length; i += PER_TRANSACTION) out.push(unsigned(revokeMessage(owner, accounts.slice(i, i + PER_TRANSACTION), blockhash)));
    return out;
  }

  /** What a transaction from revokeTransactions does, read back from its bytes, so the page can
   *  check it before a wallet sees it: { signer, revokes: [{ account, program }] }. Throws if it
   *  holds anything but Revokes signed by one wallet. */
  function readRevokes(tx) {
    let at = 0;
    const take = (n) => {
      if (at + n > tx.length) throw new Error("too short");
      const out = tx.subarray(at, at + n);
      at += n;
      return out;
    };
    const len = () => {
      let n = 0;
      for (let shift = 0; ; shift += 7) {
        const b = take(1)[0];
        n |= (b & 0x7f) << shift;
        if (!(b & 0x80)) return n;
      }
    };
    if (len() !== 1) throw new Error("not one signature");
    take(64);
    const [signers, readonlySigned, readonlyUnsigned] = take(3);
    if (signers !== 1 || readonlySigned !== 0) throw new Error("not signed by one wallet alone");
    const keys = Array.from({ length: len() }, () => encode(take(32)));
    take(32);
    const programs = keys.slice(keys.length - readonlyUnsigned);
    if (!programs.length || programs.some((p) => p !== TOKEN && p !== TOKEN_2022)) throw new Error("read-only accounts that aren't the token programs");
    const revokes = Array.from({ length: len() }, () => {
      const program = keys[take(1)[0]];
      const accounts = Array.from({ length: len() }, () => take(1)[0]);
      const data = Array.from(take(len()));
      if (!programs.includes(program)) throw new Error("an instruction for another program");
      if (data.length !== 1 || data[0] !== REVOKE) throw new Error("an instruction that isn't Revoke");
      if (accounts.length !== 2 || accounts[1] !== 0 || accounts[0] === 0 || accounts[0] >= keys.length - readonlyUnsigned) throw new Error("a Revoke with the wrong accounts");
      return { account: keys[accounts[0]], program };
    });
    if (at !== tx.length) throw new Error("bytes left over");
    return { signer: keys[0], revokes };
  }

  const api = { decode, encode, isAddress, TOKEN, TOKEN_2022, PER_TRANSACTION, revokeMessage, revokeTransactions, readRevokes };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.NeuronCheckupFix = api;
})(typeof window !== "undefined" ? window : this);
