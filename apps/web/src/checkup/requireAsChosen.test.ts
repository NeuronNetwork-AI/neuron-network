import { expect, test } from "vite-plus/test";
import { requireAsChosen } from "./requireAsChosen.ts";
import { revokeTransactions } from "./revoke.ts";
import { TOKEN } from "./tokenPrograms.ts";
import { CLOCK, OWNER, RENT, VOTE, ZERO_HASH } from "./transactions.testing.ts";

const vote = { account: VOTE, program: TOKEN };
const rent = { account: RENT, program: TOKEN };
const signedBy = (owner: string) => revokeTransactions(owner, [vote, rent], ZERO_HASH);

test("a transaction revoking exactly the chosen accounts passes", () => {
  expect(() => requireAsChosen(signedBy(OWNER), OWNER, [vote, rent])).not.toThrow();
});

test("a transaction for another wallet to sign is refused", () => {
  expect(() => requireAsChosen(signedBy(CLOCK), OWNER, [vote, rent])).toThrow("wrong signer");
});

test.for([
  ["an account that was not chosen", [vote]],
  ["a chosen account missing", [vote, rent, { account: CLOCK, program: TOKEN }]],
  ["the accounts in another order", [rent, vote]],
] as const)("a transaction with %s is refused", ([, chosen]) => {
  expect(() => requireAsChosen(signedBy(OWNER), OWNER, chosen)).toThrow(
    "doesn't match what was chosen",
  );
});
