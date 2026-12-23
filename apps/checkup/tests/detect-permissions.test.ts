import { test } from "node:test";
import assert from "node:assert/strict";
import D from "../../site/checkup/detect.js";
import type { InstructionInfo, TokenAccount, Transaction } from "../../site/checkup/detect.js";
import { found } from "../../../tests/shared/found.ts";
import { made, WALLET, tokenAccount } from "./fake-mainnet.ts";

const THIEF = made("Th1f", "x", "1111");
const ACCOUNT = made("Acct", "a", "1111");
const approval = (allowed: string, balance = "0") =>
  tokenAccount(ACCOUNT, { mint: "Mint1", delegate: THIEF, delegatedAmount: { amount: allowed }, tokenAmount: { amount: balance, decimals: 6 } });
const permission = (account: TokenAccount) => found(D.readPermissions([account], WALLET).delegates[0]);

const signed = (type: string, info: InstructionInfo): Transaction => ({
  slot: 1,
  blockTime: 1,
  meta: { err: null },
  transaction: { signatures: ["s"], message: { accountKeys: [WALLET], instructions: [{ program: "spl-token", parsed: { type, info } }] } },
});
const setAuthority = (over: InstructionInfo) => signed("setAuthority", { account: ACCOUNT, authority: WALLET, authorityType: "accountOwner", newAuthority: THIEF, ...over });

test("no list of token accounts means no permissions", () => {
  assert.deepEqual([D.readPermissions(null, WALLET), D.readPermissions([], WALLET)], [{ delegates: [], closers: [] }, { delegates: [], closers: [] }]);
});

test("entries the RPC could not parse are skipped and the ones beside them read", () => {
  const unparsed = { pubkey: "x", account: { owner: D.TOKEN, data: ["AAAA", "base64"] } };

  const { delegates } = D.readPermissions([null, {}, unparsed, approval("5")] as TokenAccount[], WALLET);

  assert.deepEqual(delegates.map((d) => d.account), [ACCOUNT]);
});

test("an approval of exactly half the largest amount is not called any amount, and one unit more is", () => {
  assert.equal(permission(approval("9223372036854775807")).any, false);
  assert.equal(permission(approval("9223372036854775808")).any, true);
});

test("an approval covers the balance when it equals it and not when it is one unit short", () => {
  assert.equal(permission(approval("100", "100")).covers, true);
  assert.equal(permission(approval("99", "100")).covers, false);
});

test("a delegate listed with no allowance is shown as allowed zero", () => {
  const bare = tokenAccount(ACCOUNT, { delegate: THIEF, tokenAmount: { amount: "1", decimals: 0 } });

  assert.deepEqual([permission(bare).allowed, permission(bare).covers], ["0", false]);
});

test("a close right on wrapped SOL is marked as holding SOL, with its lamports as text", () => {
  const [closer] = D.readPermissions([tokenAccount(ACCOUNT, { closeAuthority: THIEF })], WALLET).closers;

  assert.deepEqual([closer?.closer, closer?.native, closer?.lamports], [THIEF, true, "2039280"]);
});

test("an account that came as raw data with no size given is told apart by the data's length", () => {
  const stranger = "Drain1111111111111111111111111111111111111";

  assert.equal(D.accountKind({ owner: stranger, data: ["", "base64"] }).kind, "handed");
  assert.equal(D.accountKind({ owner: stranger, data: ["AAAA", "base64"] }).kind, "other");
});

test("a token account handed to someone else is reported with what it held", () => {
  const tx = setAuthority({});
  tx.transaction.message.accountKeys.push(ACCOUNT);
  tx.meta.preTokenBalances = [{ accountIndex: 1, mint: "Mint1", uiTokenAmount: { amount: "42", decimals: 2 } }];

  const handovers = D.handoversOf(tx, WALLET);

  assert.deepEqual(handovers.map((h) => [h.type, h.to, h.mint, h.amount, h.decimals]), [["owner", THIEF, "Mint1", "42", 2]]);
});

test("giving away the right to close an account is reported as a close handover", () => {
  assert.deepEqual(D.handoversOf(setAuthority({ authorityType: "closeAccount" }), WALLET).map((h) => [h.type, h.to]), [["close", THIEF]]);
});

const NOT_HANDOVERS: [what: string, change: InstructionInfo][] = [
  ["signed by someone else", { authority: THIEF }],
  ["that removes the authority", { newAuthority: null }],
  ["that gives it back to the wallet", { newAuthority: WALLET }],
  ["over a mint's minting right", { authorityType: "mintTokens" }],
];
for (const [what, change] of NOT_HANDOVERS) {
  test(`an authority change ${what} is not a handover`, () => {
    assert.equal(D.handoversOf(setAuthority({}), WALLET).length, 1);
    assert.deepEqual(D.handoversOf(setAuthority(change), WALLET), []);
  });
}

test("an approval the wallet gave itself is not a handover", () => {
  const approve = (delegate: string) => signed("approve", { source: ACCOUNT, owner: WALLET, delegate, amount: "5" });

  assert.deepEqual(D.handoversOf(approve(THIEF), WALLET).map((h) => [h.type, h.amount]), [["approve", "5"]]);
  assert.deepEqual(D.handoversOf(approve(WALLET), WALLET), []);
});

test("a failed or missing transaction hands nothing over", () => {
  const failed = setAuthority({});
  failed.meta.err = "AccountInUse";

  assert.deepEqual([D.handoversOf(failed, WALLET), D.handoversOf(null, WALLET)], [[], []]);
});
