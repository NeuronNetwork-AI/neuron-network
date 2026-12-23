// Wallet check-up: finds address poisoning in a wallet's history. One file for the page, the
// server and the measurements (packages/model/judge/transfers/poisoning.cjs): a browser loads it as a
// script (window.NeuronCheckup), Node requires it. It reads transactions as Solana's RPC gives
// them with `encoding: "jsonParsed"`, and nothing else: no network, no keys.
//
// Address poisoning: someone makes an address that begins and ends like one the wallet really
// deals with, and sends the wallet a tiny or zero transfer from it, so it shows up in the
// wallet's history. Wallets show an address as its first and last four characters, so a person
// who copies "the address I paid last time" from the history can copy the fake. The check on
// chain compares the same four characters at each end (programs/neuron_check/src/marks.rs).
(function (root) {
  "use strict";

  /** Characters compared at each end of an address, as wallets show it. */
  const ENDS = 4;
  /** A SOL transfer of at most this many lamports (0.0001 SOL) is dust. */
  const SOL_DUST = 100000n;
  /** Tokens whose value we know: a transfer of at most a cent of one is dust. Checked mints. */
  const STABLE = {
    EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
    Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
  };
  const SOL = "SOL";

  const keyOf = (k) => (typeof k === "string" ? k : k.pubkey);

  /** The transfers in `tx` that move SOL or a token from or to `wallet` (its token accounts
   *  included): { sig, slot, time, signed, dir: "in" | "out", other, asset, amount (BigInt),
   *  decimals }. `other` is the address on the other side: the owner of a token account where
   *  the transaction says who owns it. A transfer between two of the wallet's own accounts is
   *  left out. Failed transactions move nothing and give none. */
  function transfersOf(tx, wallet) {
    if (!tx || !tx.meta || tx.meta.err) return [];
    const msg = tx.transaction.message;
    const keys = msg.accountKeys.map(keyOf);
    const signers = new Set(msg.accountKeys.filter((k) => typeof k !== "string" && k.signer).map(keyOf));
    // Token accounts: address -> { owner, mint, decimals }, from the balances the RPC lists.
    const accounts = new Map();
    for (const b of [...(tx.meta.preTokenBalances || []), ...(tx.meta.postTokenBalances || [])]) {
      const at = keys[b.accountIndex];
      if (at && !accounts.has(at)) accounts.set(at, { owner: b.owner || null, mint: b.mint, decimals: b.uiTokenAmount ? b.uiTokenAmount.decimals : null });
    }
    const all = [...msg.instructions];
    for (const inner of tx.meta.innerInstructions || []) all.push(...inner.instructions);
    const sig = tx.transaction.signatures[0];
    const base = { sig, slot: tx.slot, time: tx.blockTime, signed: signers.has(wallet) };
    const out = [];
    for (const ix of all) {
      const p = ix.parsed;
      if (!p || typeof p !== "object" || !p.info) continue;
      const i = p.info;
      let from, to, asset, amount, decimals;
      if (ix.program === "system" && (p.type === "transfer" || p.type === "transferWithSeed")) {
        from = i.source;
        to = i.destination;
        asset = SOL;
        amount = BigInt(i.lamports);
        decimals = 9;
      } else if (ix.program === "spl-token" && (p.type === "transfer" || p.type === "transferChecked" || p.type === "transferCheckedWithFee")) {
        const src = accounts.get(i.source);
        const dst = accounts.get(i.destination);
        from = (src && src.owner) || i.authority || i.multisigAuthority || i.source;
        to = (dst && dst.owner) || i.destination;
        asset = i.mint || (src && src.mint) || (dst && dst.mint) || "unknown";
        amount = BigInt(i.tokenAmount ? i.tokenAmount.amount : i.amount);
        decimals = i.tokenAmount ? i.tokenAmount.decimals : (src && src.decimals) ?? (dst && dst.decimals) ?? null;
      } else continue;
      if (from === to) continue;
      if (from === wallet) out.push({ ...base, dir: "out", other: to, asset, amount, decimals });
      else if (to === wallet) out.push({ ...base, dir: "in", other: from, asset, amount, decimals });
    }
    return out;
  }

  /** Whether `t` is too small to be a real payment: SOL at most 0.0001, any token at zero, or a
   *  stablecoin at most a cent. Other tokens' amounts say nothing about their value. */
  function isDust(t) {
    if (t.asset === SOL) return t.amount <= SOL_DUST;
    if (t.amount === 0n) return true;
    if (STABLE[t.asset] && t.decimals != null) return t.amount <= 10n ** BigInt(Math.max(0, t.decimals - 2));
    return false;
  }

  /** How `a` and `b` compare as wallets show them: "both" ends the same, "start", "end", or
   *  null (neither end, or the same address). */
  function lookalike(a, b) {
    if (a === b) return null;
    const start = a.slice(0, ENDS) === b.slice(0, ENDS);
    const end = a.slice(-ENDS) === b.slice(-ENDS);
    return start && end ? "both" : start ? "start" : end ? "end" : null;
  }

  /** Poisoning in a wallet's transfers (from `transfersOf`, any order).
   *  - `real`: the addresses the wallet really deals with: it paid them, or they paid it, more
   *    than dust, before (or without) ever sending it dust.
   *  - `attempts`: each address that sent the wallet dust, in a transaction the wallet didn't
   *    sign, and looks like a real one: { fake, imitates, ends, firstAt, times, assets, sig,
   *    dust: { asset, amount, decimals } (the first), after } where `after` is the seconds since
   *    the wallet last dealt with the address it imitates (poisoners answer a real payment
   *    fast), or null.
   *  - `losses`: payments the wallet signed to a lookalike of a real address: { fake,
   *    imitates, ends, at, asset, amount, decimals, sig, dustFirst } where `dustFirst` says the
   *    fake had sent the wallet dust before it was paid.
   *  - `strangers`: how many addresses sent the wallet dust without looking like a real one. */
  function findPoisoning(transfers) {
    const ts = [...transfers].sort((a, b) => (a.slot - b.slot) || 0);
    const firstDust = new Map(); // address -> time it first sent the wallet dust (unsigned by it)
    for (const t of ts) if (t.dir === "in" && !t.signed && isDust(t) && !firstDust.has(t.other)) firstDust.set(t.other, t.time);
    const real = new Map(); // address -> { paid, got, first, last }
    for (const t of ts) {
      if (isDust(t)) continue;
      if (t.dir === "out" && !t.signed) continue; // the wallet's tokens moved by someone else: not a payment it chose
      const d = firstDust.get(t.other);
      if (d != null && d <= t.time) continue; // dust came first: a lookalike the wallet may have paid
      const r = real.get(t.other) || { paid: 0, got: 0, first: t.time, last: t.time, times: [] };
      if (t.dir === "out") r.paid++;
      else r.got++;
      r.last = t.time;
      r.times.push(t.time);
      real.set(t.other, r);
    }
    // Index the real addresses by their ends.
    const byStart = new Map();
    const byEnd = new Map();
    for (const a of real.keys()) {
      (byStart.get(a.slice(0, ENDS)) || byStart.set(a.slice(0, ENDS), []).get(a.slice(0, ENDS))).push(a);
      (byEnd.get(a.slice(-ENDS)) || byEnd.set(a.slice(-ENDS), []).get(a.slice(-ENDS))).push(a);
    }
    const imitated = (x) => {
      let best = null;
      for (const r of [...(byStart.get(x.slice(0, ENDS)) || []), ...(byEnd.get(x.slice(-ENDS)) || [])]) {
        const e = lookalike(x, r);
        if (!e || real.has(x)) continue;
        if (!best || (e === "both" && best.ends !== "both") || (e === best.ends && real.get(r).paid > real.get(best.imitates).paid)) best = { imitates: r, ends: e };
      }
      return best;
    };
    const attempts = new Map();
    let strangers = 0;
    for (const [x] of firstDust) {
      if (real.has(x)) continue;
      const m = imitated(x);
      if (!m) {
        strangers++;
        continue;
      }
      const dusts = ts.filter((t) => t.other === x && t.dir === "in" && !t.signed && isDust(t));
      const first = dusts[0];
      const before = real.get(m.imitates).times.filter((s) => s <= first.time);
      attempts.set(x, {
        fake: x,
        imitates: m.imitates,
        ends: m.ends,
        firstAt: first.time,
        times: dusts.length,
        assets: [...new Set(dusts.map((t) => (STABLE[t.asset] || (t.asset === SOL ? SOL : "token"))))],
        sig: first.sig,
        dust: { asset: first.asset, amount: first.amount, decimals: first.decimals },
        after: before.length ? first.time - before[before.length - 1] : null,
      });
    }
    const losses = [];
    for (const t of ts) {
      if (t.dir !== "out" || !t.signed || isDust(t) || real.has(t.other)) continue;
      const m = imitated(t.other);
      if (!m) continue;
      const d = firstDust.get(t.other);
      losses.push({ fake: t.other, imitates: m.imitates, ends: m.ends, at: t.time, asset: t.asset, amount: t.amount, decimals: t.decimals, sig: t.sig, dustFirst: d != null && d <= t.time });
    }
    return { real, attempts: [...attempts.values()], losses, strangers };
  }

  // ---- Permissions ------------------------------------------------------------------------------
  // What lets someone else move a wallet's tokens or SOL, read from the wallet's account and its
  // token accounts as the RPC gives them (getAccountInfo and getTokenAccountsByOwner with
  // `encoding: "jsonParsed"`), and from its history (handovers it signed in the past).

  const SYSTEM = "11111111111111111111111111111111";
  const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
  /** Wrapped SOL: a token account of this mint holds SOL itself. */
  const WSOL = "So11111111111111111111111111111111111111112";
  /** The most a token permission can allow: an approval for "any amount". */
  const U64_MAX = 18446744073709551615n;
  /** An approval above this was one for any amount, partly used since: a delegate's allowance
   *  goes down by what it moves. */
  const ANY = U64_MAX / 2n;

  /** What the account at `address` is, from getAccountInfo's `value` (jsonParsed; null when
   *  the address holds nothing):
   *  - "wallet": an ordinary wallet (the System Program owns it).
   *  - "empty": nothing there: no SOL, or never used. Its token accounts and history can
   *    still be read.
   *  - "handed": a wallet whose account was handed to a program (the System Program's
   *    `assign`). It holds no data, so it was a wallet; its SOL now moves only as that
   *    program says. A known drain.
   *  - "token-account": a token account, not a wallet; `wallet` is the wallet that owns it.
   *  - "mint": a token's mint.
   *  - "program": a program.
   *  - "other": an account a program keeps (a stake account, a program's own record).
   *  Gives { kind, owner (the program that owns the account), wallet? }. */
  function accountKind(value) {
    if (!value) return { kind: "empty", owner: null };
    const owner = value.owner;
    if (owner === SYSTEM) return { kind: "wallet", owner };
    if (value.executable) return { kind: "program", owner };
    const parsed = value.data && !Array.isArray(value.data) && value.data.parsed;
    if ((owner === TOKEN || owner === TOKEN_2022) && parsed) {
      if (parsed.type === "account") return { kind: "token-account", owner, wallet: parsed.info.owner };
      if (parsed.type === "mint") return { kind: "mint", owner };
    }
    const size = value.space != null ? value.space : Array.isArray(value.data) ? Math.floor((value.data[0].length * 3) / 4) : null;
    if (size === 0) return { kind: "handed", owner };
    return { kind: "other", owner };
  }

  /** Open permissions on a wallet's token accounts, from getTokenAccountsByOwner's `value` for
   *  both token programs (jsonParsed), all in one list:
   *  - `delegates`: someone else may move tokens out of the account (an approval): { account,
   *    program, mint, delegate, allowed, any (an approval for any amount, maybe partly used),
   *    covers (it allows at least the account's whole balance), balance, decimals, native
   *    (wrapped SOL) }. An approval on an empty account still matters: whatever arrives there
   *    later can be taken.
   *    Amounts are strings of whole units.
   *  - `closers`: someone else may close the account and take the SOL in it: { account,
   *    program, mint, closer, balance, decimals, native, lamports }. On a wrapped-SOL account
   *    that's all of it; on any other they can close it only once it's empty, and take the
   *    deposit it holds (about 0.002 SOL).
   *  An approval or a close right the wallet gave itself is left out. */
  function readPermissions(list, wallet) {
    const delegates = [];
    const closers = [];
    for (const a of list || []) {
      const parsed = a && a.account && a.account.data && a.account.data.parsed;
      if (!parsed || parsed.type !== "account" || !parsed.info) continue;
      const i = parsed.info;
      const t = i.tokenAmount || { amount: "0", decimals: 0 };
      const base = { account: a.pubkey, program: a.account.owner, mint: i.mint, balance: t.amount, decimals: t.decimals, native: i.mint === WSOL || Boolean(i.isNative) };
      if (i.delegate && i.delegate !== wallet) {
        const allowed = i.delegatedAmount ? String(i.delegatedAmount.amount) : "0";
        delegates.push({ ...base, delegate: i.delegate, allowed, any: BigInt(allowed) > ANY, covers: BigInt(allowed) >= BigInt(t.amount) });
      }
      if (i.closeAuthority && i.closeAuthority !== wallet) closers.push({ ...base, closer: i.closeAuthority, lamports: a.account.lamports != null ? String(a.account.lamports) : null });
    }
    return { delegates, closers };
  }

  /** Permissions the wallet gave away in `tx`, as it signed them: { sig, slot, time, type,
   *  account, to, mint, amount, decimals }. `type` is
   *  - "owner": a token account handed to `to` (the token program's SetAuthority of the
   *    account's owner). The account and what's in it are theirs from then on.
   *  - "close": the right to close a token account given to `to`.
   *  - "wallet": the wallet itself handed to the program `to` (the System Program's assign).
   *  - "approve": `to` allowed to move up to `amount` of a token account's tokens.
   *  `mint` and `amount` (what the account held just before) come from the balances the
   *  transaction lists, where it lists them. */
  function handoversOf(tx, wallet) {
    if (!tx || !tx.meta || tx.meta.err) return [];
    const msg = tx.transaction.message;
    const keys = msg.accountKeys.map(keyOf);
    const held = new Map(); // token account -> { mint, amount, decimals } just before
    for (const b of tx.meta.preTokenBalances || []) {
      const at = keys[b.accountIndex];
      if (at) held.set(at, { mint: b.mint, amount: b.uiTokenAmount ? b.uiTokenAmount.amount : null, decimals: b.uiTokenAmount ? b.uiTokenAmount.decimals : null });
    }
    for (const b of tx.meta.postTokenBalances || []) {
      const at = keys[b.accountIndex];
      if (at && !held.has(at)) held.set(at, { mint: b.mint, amount: null, decimals: b.uiTokenAmount ? b.uiTokenAmount.decimals : null });
    }
    const all = [...msg.instructions];
    for (const inner of tx.meta.innerInstructions || []) all.push(...inner.instructions);
    const base = { sig: tx.transaction.signatures[0], slot: tx.slot, time: tx.blockTime };
    const out = [];
    for (const ix of all) {
      const p = ix.parsed;
      if (!p || typeof p !== "object" || !p.info) continue;
      const i = p.info;
      const by = i.authority || i.owner || i.multisigAuthority || i.multisigOwner;
      const tokens = (account) => held.get(account) || { mint: i.mint || null, amount: null, decimals: null };
      if (ix.program === "system" && (p.type === "assign" || p.type === "assignWithSeed") && i.account === wallet && i.owner !== SYSTEM) {
        out.push({ ...base, type: "wallet", account: wallet, to: i.owner, mint: null, amount: null, decimals: null });
      } else if (ix.program === "spl-token" && p.type === "setAuthority" && by === wallet && (i.authorityType === "accountOwner" || i.authorityType === "closeAccount") && i.newAuthority && i.newAuthority !== wallet) {
        out.push({ ...base, type: i.authorityType === "accountOwner" ? "owner" : "close", account: i.account, to: i.newAuthority, ...tokens(i.account) });
      } else if (ix.program === "spl-token" && (p.type === "approve" || p.type === "approveChecked") && by === wallet && i.delegate !== wallet) {
        const t = tokens(i.source);
        out.push({ ...base, type: "approve", account: i.source, to: i.delegate, mint: t.mint, amount: i.tokenAmount ? i.tokenAmount.amount : i.amount, decimals: i.tokenAmount ? i.tokenAmount.decimals : t.decimals });
      }
    }
    return out;
  }

  const api = { ENDS, SOL_DUST, STABLE, SYSTEM, TOKEN, TOKEN_2022, WSOL, U64_MAX, transfersOf, isDust, lookalike, findPoisoning, accountKind, readPermissions, handoversOf };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.NeuronCheckup = api;
})(typeof window !== "undefined" ? window : this);
