import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { answer } from "../testing/renderPage.tsx";
import { encode } from "./base58.ts";
import { approval, button, openCheckup, report, sendingWallet } from "./checkupPage.testing.tsx";
import type { WalletStage } from "./checkupPage.testing.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import { OWNER } from "./transactions.testing.ts";

const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const said = () => document.querySelector("[aria-live].cu__fixout")?.textContent;
const note = () => document.querySelector(".cu__fixnote")?.textContent;
const permissions = Array.from({ length: 25 }, (_, index) =>
  approval({ account: encode(new Uint8Array(32).fill(index + 1)) }),
);
const stillGiven = (...delegates: readonly object[]) => answer(200, { delegates });

beforeEach(() => void vi.useFakeTimers());

async function checked(shown: FakeAnswer, stage: WalletStage = {}) {
  const wallet = sendingWallet(stage);
  const scan = answer(200, report({ delegates: permissions }));
  openCheckup({ scan, permissions: shown }, wallet);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: OWNER } });
  fireEvent.click(button("Check"));
  await later(10);
  return wallet;
}

async function removing(shown: FakeAnswer, stage: WalletStage = {}) {
  const wallet = await checked(shown, stage);
  fireEvent.click(button("Remove 25 permissions"));
  await later(10);
  return wallet;
}

test("more than twenty permissions are announced as the transactions they take", async () => {
  await checked(stillGiven());

  expect(note()).toBe(
    "2 transactions your wallet signs. They remove these permissions and nothing else. They move no tokens or SOL, and the fee is about 0.000005 SOL each.",
  );
});

test.for([
  ["User rejected the request", "You didn't approve transaction 2 of 2, so it wasn't sent."],
  ["Blockhash not found", "Transaction 2 of 2 expired before it was sent."],
  ["no funds", "Transaction 2 of 2 didn't go through. The wallet said: no funds"],
])(
  "after a second transaction ends in %s the first one still counts",
  async ([refuses = "", why]) => {
    await removing(stillGiven(...permissions.slice(20)), { refuses, refusesAfter: 1 });

    await later(2_000);

    expect(said()).toBe(`Solana shows 20 of 25 removed so far. ${why} View the transaction ↗`);
    expect(button("Remove 5 permissions").hasAttribute("disabled")).toBe(false);
  },
);

test("the permissions seen removed count even when the last look fails", async () => {
  let looks = 0;
  const once = () =>
    ((looks += 1) === 1 ? stillGiven(...permissions.slice(20)) : answer(503, {}))();
  await removing(once);

  await later(95_000);

  expect(said()).toContain("Solana shows 20 of 25 removed so far. Check again in a minute.");
});

test("changing a choice while the wallet is asked doesn't let a second removal start", async () => {
  const wallet = sendingWallet();
  const asked = vi.fn(() => new Promise<never>(() => undefined));
  const silent = { "solana:signAndSendTransaction": { signAndSendTransaction: asked } };
  const scan = answer(200, report({ delegates: permissions }));
  openCheckup({ scan }, { ...wallet, features: { ...wallet.features, ...silent } });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: OWNER } });
  fireEvent.click(button("Check"));
  await later(10);
  fireEvent.click(button("Remove 25 permissions"));
  await later(10);

  fireEvent.click(screen.getAllByRole("checkbox")[0] ?? document.body);
  fireEvent.click(button("Remove 24 permissions"));
  await later(10);

  expect(asked).toHaveBeenCalledTimes(1);
});
