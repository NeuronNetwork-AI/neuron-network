// Wallet check-up: what it finds (apps/site/checkup/detect.js), the one transaction it asks a wallet
// to sign (apps/site/checkup/fix.js) and the server between them (apps/checkup/server.ts).
//
//   npm run checkup:test
//
// The fixtures are real wallets from Solana mainnet with every address, signature and time
// swapped for made-up ones (apps/checkup/make-fixtures.ts says how):
//   poisoned.json     a wallet poisoned four times, three of the fakes matching both ends
//   approvals.json    a drained wallet whose approvals, given to the drainer, are still open
//   handed-over.json  a drained wallet that handed twelve token accounts to the drainer
//
// The last test removes real approvals on a local validator and runs only when asked:
//   CHECKUP_VALIDATOR=http://127.0.0.1:8899 npm run checkup:test

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { Keypair, PublicKey, Message, Transaction, Connection } from "@solana/web3.js";
import type { ParsedAccountData } from "@solana/web3.js";
import * as spl from "@solana/spl-token";
import D from "../../site/checkup/detect.js";
import F from "../../site/checkup/fix.js";
import type { Account, Amount, TokenAccount, Transaction as WalletTransaction } from "../../site/checkup/detect.js";
import { found as present } from "../../../tests/shared/found.ts";
import { freshServer } from "./fake-mainnet.ts";
import type { Body } from "./fake-mainnet.ts";

type Fixture = { wallet: string; account: Account; tokenAccounts: TokenAccount[]; history: WalletTransaction[] };

const fixture = (name: string): Fixture => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", `${name}.json`), "utf8"));
const poisoned = fixture("poisoned");
const approvals = fixture("approvals");
const handed = fixture("handed-over");
const transfers = (x: Fixture) => x.history.flatMap((t) => D.transfersOf(t, x.wallet));

// ---- poisoning --------------------------------------------------------------------------------

test("a poisoned wallet: four fakes, three matching both ends, each soon after a real payment", () => {
  const found = D.findPoisoning(transfers(poisoned));
  assert.equal(found.attempts.length, 4);
  assert.equal(found.attempts.filter((a) => a.ends === "both").length, 3);
  assert.equal(found.attempts.filter((a) => a.ends === "end").length, 1);
  assert.equal(found.strangers, 11);
  assert.equal(found.real.size, 13);
  assert.equal(found.losses.length, 0);
  for (const a of found.attempts) {
    // Each fake looks like a real address, isn't one, and came within minutes of a payment to it.
    assert.ok(found.real.has(a.imitates));
    assert.ok(!found.real.has(a.fake));
    assert.equal(D.lookalike(a.fake, a.imitates), a.ends);
    assert.ok(a.after != null && a.after >= 0 && a.after <= 600, `${a.after} s after`);
    assert.deepEqual(a.assets, ["SOL"]);
    assert.ok(present(found.real.get(a.imitates)).paid >= 1);
  }
});

test("paying a fake after its dust is a loss, and the fake never counts as real", () => {
  const found = D.findPoisoning(transfers(poisoned));
  const fake = present(found.attempts.find((a) => a.ends === "both"));
  // The wallet's own real payment to the address the fake imitates, sent to the fake an hour
  // after the dust instead: the mistake poisoning is for.
  const real = poisoned.history.find((t) => D.transfersOf(t, poisoned.wallet).some((x) => x.dir === "out" && x.other === fake.imitates && !D.isDust(x)));
  const mistake: WalletTransaction = JSON.parse(JSON.stringify(real).split(fake.imitates).join(fake.fake));
  mistake.blockTime = fake.firstAt + 3600;
  mistake.slot = Math.max(...poisoned.history.map((t) => t.slot)) + 1;
  mistake.transaction.signatures = ["mistake"];
  const again = D.findPoisoning([...transfers(poisoned), ...D.transfersOf(mistake, poisoned.wallet)]);
  assert.equal(again.losses.length, 1);
  const loss = present(again.losses[0]);
  assert.equal(loss.fake, fake.fake);
  assert.equal(loss.imitates, fake.imitates);
  assert.equal(loss.ends, "both");
  assert.equal(loss.dustFirst, true);
  assert.equal(loss.asset, "SOL");
  assert.ok(!again.real.has(fake.fake));
  assert.equal(again.attempts.length, 4);
});

test("dust: SOL up to 0.0001, any token at zero, a stablecoin up to a cent", () => {
  const usdc = present(Object.keys(D.STABLE).find((m) => D.STABLE[m] === "USDC"));
  assert.ok(D.isDust({ asset: "SOL", amount: 100000n } as Amount));
  assert.ok(!D.isDust({ asset: "SOL", amount: 100001n } as Amount));
  assert.ok(D.isDust({ asset: "SomeMint", amount: 0n, decimals: 6 }));
  assert.ok(!D.isDust({ asset: "SomeMint", amount: 1n, decimals: 6 }));
  assert.ok(D.isDust({ asset: usdc, amount: 10000n, decimals: 6 }));
  assert.ok(!D.isDust({ asset: usdc, amount: 10001n, decimals: 6 }));
});

test("lookalikes: the first and last four characters, as wallets show them", () => {
  const a = "7xKpQ3aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaw9aF2";
  assert.equal(D.lookalike(a, "7xKpZrbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbh9aF2"), "both");
  assert.equal(D.lookalike(a, "7xKpZrbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbhXXXX"), "start");
  assert.equal(D.lookalike(a, "XXXXZrbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbh9aF2"), "end");
  assert.equal(D.lookalike(a, a), null);
  assert.equal(D.lookalike(a, "XXXXZrbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbhXXXX"), null);
});

// ---- permissions ------------------------------------------------------------------------------

test("a drained wallet: ten approvals to the drainer still open, all for any amount", () => {
  const { delegates, closers } = D.readPermissions(approvals.tokenAccounts, approvals.wallet);
  assert.equal(delegates.length, 10);
  assert.equal(closers.length, 0);
  assert.equal(new Set(delegates.map((d) => d.delegate)).size, 1);
  for (const d of delegates) {
    assert.ok(d.any && d.covers);
    assert.ok([D.TOKEN, D.TOKEN_2022].includes(d.program));
  }
  // Partly used: the drainer moved tokens with them, which lowered what's left to allow.
  assert.ok(delegates.some((d) => BigInt(d.allowed) < D.U64_MAX));
  // Empty accounts with an approval still open: whatever arrives there can be taken.
  assert.ok(delegates.some((d) => d.balance === "0"));
  // The history holds the approvals that gave them.
  const given = approvals.history.flatMap((t) => D.handoversOf(t, approvals.wallet)).filter((h) => h.type === "approve");
  for (const d of delegates) assert.ok(given.some((g) => g.account === d.account && g.to === d.delegate), d.account);
});

test("a drained wallet: twelve token accounts handed to one address, with what each held", () => {
  const h = handed.history.flatMap((t) => D.handoversOf(t, handed.wallet));
  assert.equal(h.length, 12);
  assert.ok(h.every((x) => x.type === "owner"));
  assert.equal(new Set(h.map((x) => x.to)).size, 1);
  assert.equal(new Set(h.map((x) => x.account)).size, 12);
  assert.ok(h.every((x) => x.mint && x.amount === "1" && x.decimals === 0), "NFTs, one each");
  // Eleven are someone else's now. One is the wallet's again, empty: closed by whoever took it
  // and made anew at the same address, the wallet's usual account for that token.
  const now = new Map(handed.tokenAccounts.map((a) => [a.pubkey, a.account.data.parsed.info]));
  const again = h.filter((x) => now.has(x.account));
  assert.equal(again.length, 1);
  const mine = present(again[0]);
  const held = present(now.get(mine.account));
  assert.equal(held.owner, handed.wallet);
  assert.equal(held.mint, mine.mint);
  assert.equal(held.tokenAmount?.amount, "0");
});

test("approvals and close rights the wallet gave itself aren't permissions", () => {
  const acct: TokenAccount = JSON.parse(JSON.stringify(approvals.tokenAccounts[0]));
  acct.account.data.parsed.info.delegate = approvals.wallet;
  acct.account.data.parsed.info.closeAuthority = approvals.wallet;
  assert.deepEqual(D.readPermissions([acct], approvals.wallet), { delegates: [], closers: [] });
  acct.account.data.parsed.info.delegate = undefined;
  acct.account.data.parsed.info.closeAuthority = "Stranger11111111111111111111111111111111111";
  const { closers } = D.readPermissions([acct], approvals.wallet);
  assert.equal(closers.length, 1);
  assert.equal(closers[0]?.closer, "Stranger11111111111111111111111111111111111");
});

test("what an address is: a wallet, empty, handed to a program, a token account, a mint, a program", () => {
  assert.equal(D.accountKind(poisoned.account).kind, "wallet");
  assert.equal(D.accountKind(null).kind, "empty");
  // The System Program's assign changes a wallet's owner and leaves it with no data.
  const handedWallet = { ...poisoned.account, owner: "Drain1111111111111111111111111111111111111", space: 0, data: ["", "base64"] };
  assert.deepEqual(D.accountKind(handedWallet), { kind: "handed", owner: "Drain1111111111111111111111111111111111111" });
  const t = present(approvals.tokenAccounts[0]);
  assert.deepEqual(D.accountKind({ ...t.account, space: 165 }), { kind: "token-account", owner: t.account.owner, wallet: approvals.wallet });
  assert.equal(D.accountKind({ owner: D.TOKEN, executable: false, space: 82, data: { program: "spl-token", parsed: { type: "mint", info: {} } } }).kind, "mint");
  assert.equal(D.accountKind({ owner: "BPFLoaderUpgradeab1e11111111111111111111111", executable: true, space: 36, data: ["", "base64"] }).kind, "program");
  assert.equal(D.accountKind({ owner: "Stake11111111111111111111111111111111111111", executable: false, space: 200, data: ["", "base64"] }).kind, "other");
});

test("a wallet handed to a program, from its history", () => {
  const tx: WalletTransaction = JSON.parse(JSON.stringify(poisoned.history[0]));
  const info = { account: poisoned.wallet, owner: "Drain1111111111111111111111111111111111111" };
  tx.transaction.message.instructions = [{ program: "system", programId: D.SYSTEM, parsed: { type: "assign", info } }];
  tx.meta.innerInstructions = [];
  const h = D.handoversOf(tx, poisoned.wallet);
  assert.equal(h.length, 1);
  assert.equal(h[0]?.type, "wallet");
  assert.equal(h[0]?.to, "Drain1111111111111111111111111111111111111");
  // Making a new account and handing it to a program is ordinary: not the wallet's own.
  info.account = "NewAccount111111111111111111111111111111111";
  assert.equal(D.handoversOf(tx, poisoned.wallet).length, 0);
});

// ---- the transaction the page signs -----------------------------------------------------------

test("base58 matches web3.js", () => {
  for (let i = 0; i < 2000; i++) {
    const k = Keypair.generate().publicKey;
    assert.deepEqual(Buffer.from(F.decode(k.toBase58())), k.toBuffer());
    assert.equal(F.encode(k.toBytes()), k.toBase58());
  }
  for (const a of [D.SYSTEM, D.TOKEN, D.WSOL]) assert.equal(F.encode(F.decode(a)), a);
  assert.ok(F.isAddress(D.SYSTEM));
  assert.ok(!F.isAddress("0OIl11111111111111111111111111111"));
  assert.ok(!F.isAddress("abc"));
  assert.ok(!F.isAddress(undefined));
});

test("the fix is the token program's Revoke for each account, signed by the wallet, and nothing else", () => {
  const owner = Keypair.generate().publicKey;
  const blockhash = Keypair.generate().publicKey.toBase58();
  const accounts = [D.TOKEN, D.TOKEN_2022, D.TOKEN].map((program) => ({ account: Keypair.generate().publicKey.toBase58(), program }));
  const [first, ...more] = F.revokeTransactions(owner.toBase58(), accounts, blockhash);
  const tx = present(first);
  assert.equal(more.length, 0);
  // What web3.js reads in it is what it reads in a transaction it builds itself from
  // spl-token's own Revoke, with the wallet paying (which makes the wallet writable in both).
  const read = Transaction.populate(Message.from(tx.subarray(65)));
  assert.equal(read.feePayer?.toBase58(), owner.toBase58());
  assert.equal(read.recentBlockhash, blockhash);
  const theirs = new Transaction({ feePayer: owner, recentBlockhash: blockhash });
  for (const a of accounts) theirs.add(spl.createRevokeInstruction(new PublicKey(a.account), owner, [], new PublicKey(a.program)));
  const want = Transaction.populate(Message.from(theirs.serializeMessage())).instructions;
  assert.equal(read.instructions.length, want.length);
  read.instructions.forEach((ix, i) => {
    const theirIx = present(want[i]);
    assert.equal(ix.programId.toBase58(), theirIx.programId.toBase58());
    assert.deepEqual(Buffer.from(ix.data), Buffer.from(theirIx.data));
    assert.deepEqual(
      ix.keys.map((k) => [k.pubkey.toBase58(), k.isSigner, k.isWritable]),
      theirIx.keys.map((k) => [k.pubkey.toBase58(), k.isSigner, k.isWritable]),
    );
  });
  // One empty signature, for the wallet.
  assert.equal(tx[0], 1);
  assert.ok(tx.subarray(1, 65).every((b) => b === 0));
  // And the page's own check reads it back.
  assert.deepEqual(F.readRevokes(tx), { signer: owner.toBase58(), revokes: accounts });
});

test("many approvals go in transactions of twenty, each under Solana's 1,232 bytes", () => {
  const owner = Keypair.generate().publicKey.toBase58();
  const accounts = Array.from({ length: 45 }, (_, i) => ({ account: Keypair.generate().publicKey.toBase58(), program: i % 3 ? D.TOKEN : D.TOKEN_2022 }));
  const txs = F.revokeTransactions(owner, accounts, Keypair.generate().publicKey.toBase58());
  assert.deepEqual(txs.map((t) => F.readRevokes(t).revokes.length), [20, 20, 5]);
  for (const t of txs) assert.ok(t.length <= 1232, `${t.length} bytes`);
  assert.deepEqual(txs.flatMap((t) => F.readRevokes(t).revokes), accounts);
});

test("the page refuses a transaction that does anything but Revoke", () => {
  const owner = Keypair.generate().publicKey.toBase58();
  const own = { account: Keypair.generate().publicKey.toBase58(), program: D.TOKEN };
  const accounts = [own];
  const good = present(F.revokeTransactions(owner, accounts, Keypair.generate().publicKey.toBase58())[0]);
  const bad = (change: (tx: Uint8Array) => void) => {
    const t = Uint8Array.from(good);
    change(t);
    return t;
  };
  assert.throws(() => F.readRevokes(bad((t) => (t[t.length - 1] = 3))), /isn't Revoke/); // a Transfer
  assert.throws(() => F.readRevokes(bad((t) => (t[t.length - 1] = 6))), /isn't Revoke/); // SetAuthority
  assert.throws(() => F.readRevokes(bad((t) => (t[65] = 2))), /one wallet/); // a second signer
  assert.throws(() => F.readRevokes(Uint8Array.from([...good, 0])), /left over/);
  assert.throws(() => F.readRevokes(good.subarray(0, good.length - 1)), /short/);
  assert.throws(() => F.revokeMessage(owner, [{ account: own.account, program: D.SYSTEM }], D.SYSTEM), /token program/);
  assert.throws(() => F.revokeMessage(owner, [own, own], D.SYSTEM), /twice/);
  assert.throws(() => F.revokeMessage("nope", accounts, D.SYSTEM), /address/);
});

// ---- the server -------------------------------------------------------------------------------

/** A stand-in RPC that answers from the fixtures, counting calls. With `noHelius` it doesn't
 *  know getTransactionsForAddress, like an ordinary RPC. A token account added to `revoked`
 *  answers from then on without its delegate, as after a Revoke. */
type FakeRpc = { server: http.Server; calls: string[]; revoked: Set<string>; url: string };

function fakeRpc({ noHelius = false } = {}): Promise<FakeRpc> {
  const wallets = new Map([poisoned, approvals, handed].map((x) => [x.wallet, x]));
  const calls: string[] = [];
  const revoked = new Set<string>();
  const asNow = (a: TokenAccount) => {
    if (!revoked.has(a.pubkey)) return a;
    const info = { ...a.account.data.parsed.info };
    delete info.delegate;
    delete info.delegatedAmount;
    return { ...a, account: { ...a.account, data: { ...a.account.data, parsed: { ...a.account.data.parsed, info } } } };
  };
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const { method, params }: { method: string; params: [string, { programId: string }] } = JSON.parse(body);
    calls.push(method);
    const answer = (result: unknown) => res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
    const fail = (code: number, message: string) => res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code, message } }));
    const x = wallets.get(params[0]);
    const tokenAccount = approvals.tokenAccounts.find((a) => a.pubkey === params[0]);
    if (method === "getAccountInfo" && tokenAccount) return answer({ context: { slot: 1 }, value: { ...tokenAccount.account, space: 165 } });
    if (method === "getLatestBlockhash") return answer({ context: { slot: 1 }, value: { blockhash: D.SYSTEM, lastValidBlockHeight: 99 } });
    if (method === "getAccountInfo") return answer({ context: { slot: 1 }, value: x ? x.account : null });
    if (method === "getTokenAccountsByOwner") return answer({ context: { slot: 1 }, value: x ? x.tokenAccounts.filter((a) => a.account.owner === params[1].programId).map(asNow) : [] });
    if (method === "getTransactionsForAddress") return noHelius ? fail(-32601, "Method not found") : answer({ data: x ? x.history : [] });
    if (method === "getSignaturesForAddress") return answer((x ? x.history : []).map((t) => ({ signature: t.transaction.signatures[0], err: null })));
    if (method === "getTransaction") {
      for (const w of wallets.values()) for (const t of w.history) if (t.transaction.signatures[0] === params[0]) return answer(t);
      return answer(null);
    }
    fail(-32601, "Method not found");
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, calls, revoked, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })));
}

/** The check-up's server on a free port, reading from `rpcUrl`. A fresh copy each time, so the
 *  limits start from nothing. */
async function checkupServer(rpcUrl: string, env: Record<string, string> = {}): Promise<{ server: http.Server; url: string }> {
  Object.assign(process.env, { CHECKUP_RPC: rpcUrl, CHECKUP_DAILY_SCANS: "2000", ...env });
  const mod = await freshServer();
  const server = mod.start(0);
  return new Promise((resolve) => server.on("listening", () => resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` })));
}

const post = (url: string, body: unknown, ip = "203.0.113.1") =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: (await r.json()) as Body }));

test("the server scans an address and says what the page shows, never writing the address down", async (t) => {
  const rpc = await fakeRpc();
  const logged: string[] = [];
  const log = console.log;
  const err = console.error;
  console.log = (...a) => logged.push(a.join(" "));
  console.error = (...a) => logged.push(a.join(" "));
  const app = await checkupServer(rpc.url);
  t.after(() => {
    console.log = log;
    console.error = err;
    app.server.close();
    rpc.server.close();
  });

  const r = await post(`${app.url}/checkup/scan`, { address: poisoned.wallet });
  assert.equal(r.status, 200);
  assert.equal(r.body.kind, "wallet");
  assert.equal(r.body.fakeCount, 4);
  assert.equal(r.body.fakes[0]?.ends, "both");
  assert.ok(r.body.fakes.every((f) => f.real && f.real.paid >= 1));
  assert.deepEqual(r.body.history, { read: 66, all: true, from: Math.min(...poisoned.history.map((x) => x.blockTime)), to: Math.max(...poisoned.history.map((x) => x.blockTime)) });

  const a = await post(`${app.url}/checkup/scan`, { address: approvals.wallet });
  assert.equal(a.body.delegates.length, 10);
  assert.ok(a.body.delegates.every((d) => d.since && d.since.at && d.since.sig), "each approval dated from the history");
  assert.equal(a.body.tokens[present(Object.keys(D.STABLE)[0])]?.symbol, "USDC");

  const h = await post(`${app.url}/checkup/scan`, { address: handed.wallet });
  assert.equal(h.body.handovers.length, 12);
  assert.equal(h.body.handovers.filter((x) => x.mineAgain).length, 1);

  // A token account pasted by mistake is pointed at the wallet that owns it, without reading
  // its history.
  const reads = rpc.calls.length;
  const ta = await post(`${app.url}/checkup/scan`, { address: approvals.tokenAccounts[0]?.pubkey });
  assert.equal(ta.body.kind, "token-account");
  assert.equal(ta.body.wallet, approvals.wallet);
  assert.ok(!rpc.calls.slice(reads).includes("getTransactionsForAddress"));

  const p = await post(`${app.url}/checkup/permissions`, { address: approvals.wallet });
  assert.equal(p.status, 200);
  assert.equal(p.body.delegates.length, 10);

  const bh = await fetch(`${app.url}/checkup/blockhash`).then((x) => x.json() as Promise<{ blockhash: string }>);
  assert.equal(bh.blockhash, D.SYSTEM);

  for (const line of logged) for (const w of [poisoned.wallet, approvals.wallet, handed.wallet, "203.0.113.1"]) assert.ok(!line.includes(w), `logged: ${line}`);
});

test("the server: a repeat within two minutes comes from memory; bad input and too many checks are refused", async (t) => {
  const rpc = await fakeRpc();
  const app = await checkupServer(rpc.url);
  t.after(() => {
    app.server.close();
    rpc.server.close();
  });
  await post(`${app.url}/checkup/scan`, { address: poisoned.wallet }, "198.51.100.7");
  const before = rpc.calls.length;
  const again = await post(`${app.url}/checkup/scan`, { address: poisoned.wallet }, "198.51.100.7");
  assert.equal(again.status, 200);
  assert.equal(rpc.calls.length, before, "no new reads");

  assert.equal((await post(`${app.url}/checkup/scan`, { address: "not an address" }, "198.51.100.8")).status, 400);
  assert.equal((await post(`${app.url}/checkup/scan`, {}, "198.51.100.8")).status, 400);
  const big = await fetch(`${app.url}/checkup/scan`, { method: "POST", headers: { "x-real-ip": "198.51.100.8" }, body: "x".repeat(5000) });
  assert.equal(big.status, 400);
  assert.equal((await fetch(`${app.url}/checkup/nothing`)).status, 404);

  // Eight scans per visitor per ten minutes; another visitor still gets theirs.
  for (let i = 0; i < 8; i++) assert.equal((await post(`${app.url}/checkup/scan`, { address: handed.wallet }, "198.51.100.9")).status, 200);
  assert.equal((await post(`${app.url}/checkup/scan`, { address: handed.wallet }, "198.51.100.9")).status, 429);
  assert.equal((await post(`${app.url}/checkup/scan`, { address: handed.wallet }, "198.51.100.10")).status, 200);
});

test("the server: after a removal, checking the address again reads it again", async (t) => {
  const rpc = await fakeRpc();
  const app = await checkupServer(rpc.url);
  t.after(() => {
    app.server.close();
    rpc.server.close();
  });
  const first = await post(`${app.url}/checkup/scan`, { address: approvals.wallet });
  assert.equal(first.body.delegates.length, 10);
  // Nothing changed yet: the page's read leaves the scan in memory.
  await post(`${app.url}/checkup/permissions`, { address: approvals.wallet });
  let before = rpc.calls.length;
  assert.equal((await post(`${app.url}/checkup/scan`, { address: approvals.wallet })).body.delegates.length, 10);
  assert.equal(rpc.calls.length, before, "still from memory");
  // Two approvals removed: the read that shows it makes the next check read again.
  for (const d of first.body.delegates.slice(0, 2)) rpc.revoked.add(d.account);
  assert.equal((await post(`${app.url}/checkup/permissions`, { address: approvals.wallet })).body.delegates.length, 8);
  before = rpc.calls.length;
  assert.equal((await post(`${app.url}/checkup/scan`, { address: approvals.wallet })).body.delegates.length, 8);
  assert.ok(rpc.calls.length > before, "read again");
});

test("the server: a day's scans are capped for everyone together", async (t) => {
  const rpc = await fakeRpc();
  const app = await checkupServer(rpc.url, { CHECKUP_DAILY_SCANS: "2" });
  t.after(() => {
    app.server.close();
    rpc.server.close();
  });
  assert.equal((await post(`${app.url}/checkup/scan`, { address: poisoned.wallet }, "192.0.2.1")).status, 200);
  assert.equal((await post(`${app.url}/checkup/scan`, { address: approvals.wallet }, "192.0.2.2")).status, 200);
  assert.equal((await post(`${app.url}/checkup/scan`, { address: handed.wallet }, "192.0.2.3")).status, 503);
  // One already read is still answered from memory.
  assert.equal((await post(`${app.url}/checkup/scan`, { address: poisoned.wallet }, "192.0.2.4")).status, 200);
});

test("the server finds the same on an RPC without Helius's history method", async (t) => {
  const rpc = await fakeRpc({ noHelius: true });
  const app = await checkupServer(rpc.url);
  t.after(() => {
    app.server.close();
    rpc.server.close();
  });
  const r = await post(`${app.url}/checkup/scan`, { address: poisoned.wallet }, "192.0.2.50");
  assert.equal(r.status, 200);
  assert.equal(r.body.fakeCount, 4);
  assert.equal(r.body.history.read, 66);
  assert.ok(rpc.calls.includes("getSignaturesForAddress"));
});

// ---- on a validator ---------------------------------------------------------------------------

test("on a validator: the fix removes approvals on both token programs, and moves nothing", { skip: !process.env.CHECKUP_VALIDATOR }, async () => {
  // An ed25519 key from the keypair's 32-byte seed, for Node's own signing.
  const signer = (kp: Keypair) => crypto.createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(kp.secretKey.subarray(0, 32))]), format: "der", type: "pkcs8" });
  const conn = new Connection(present(process.env.CHECKUP_VALIDATOR), "confirmed");
  const owner = Keypair.generate();
  const drainer = Keypair.generate().publicKey;
  const sig = await conn.requestAirdrop(owner.publicKey, 2e9);
  await conn.confirmTransaction(sig, "confirmed");
  const accounts: { account: string; program: string }[] = [];
  for (const program of [spl.TOKEN_PROGRAM_ID, spl.TOKEN_2022_PROGRAM_ID]) {
    const mint = await spl.createMint(conn, owner, owner.publicKey, null, 6, undefined, undefined, program);
    const ata = await spl.createAssociatedTokenAccount(conn, owner, mint, owner.publicKey, undefined, program);
    await spl.mintTo(conn, owner, mint, ata, owner, 5_000_000, [], undefined, program);
    await spl.approve(conn, owner, ata, drainer, owner, D.U64_MAX, [], undefined, program);
    accounts.push({ account: ata.toBase58(), program: program.toBase58() });
  }
  const before = D.readPermissions(
    [...(await conn.getParsedTokenAccountsByOwner(owner.publicKey, { programId: spl.TOKEN_PROGRAM_ID })).value, ...(await conn.getParsedTokenAccountsByOwner(owner.publicKey, { programId: spl.TOKEN_2022_PROGRAM_ID })).value].map((a) => ({ pubkey: a.pubkey.toBase58(), account: { ...a.account, owner: a.account.owner.toBase58() } })),
    owner.publicKey.toBase58(),
  );
  assert.equal(before.delegates.length, 2);
  assert.ok(before.delegates.every((d) => d.any));

  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const [first] = F.revokeTransactions(owner.publicKey.toBase58(), before.delegates.map((d) => ({ account: d.account, program: d.program })), blockhash);
  const tx = present(first);
  // The wallet's part: sign the message and put the signature in the empty slot.
  tx.set(crypto.sign(null, tx.subarray(65), signer(owner)), 1);
  const lamports = await conn.getBalance(owner.publicKey);
  const sent = await conn.sendRawTransaction(tx);
  await conn.confirmTransaction(sent, "confirmed");

  for (const a of accounts) {
    const info = (present((await conn.getParsedAccountInfo(new PublicKey(a.account))).value).data as ParsedAccountData).parsed.info;
    assert.equal(info.delegate, undefined);
    assert.equal(info.tokenAmount.amount, "5000000");
  }
  // Only the fee left the wallet.
  assert.equal(lamports - (await conn.getBalance(owner.publicKey)), 5000);
});
