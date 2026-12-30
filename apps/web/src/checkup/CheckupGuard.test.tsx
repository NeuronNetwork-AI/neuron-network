import { fireEvent, screen } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { answer } from "../testing/renderPage.tsx";
import { approval, button, openCheckup, report, sendingWallet } from "./checkupPage.testing.tsx";
import type * as Revoke from "./revoke.ts";
import { OWNER } from "./transactions.testing.ts";

vi.mock("./revoke.ts", async (original) => {
  const real = await original<typeof Revoke>();
  const revokeTransactions: typeof Revoke.revokeTransactions = (owner, approvals, blockhash) => {
    const account = "SysvarC1ock11111111111111111111111111111111";
    const extra = approvals.map((approval) => ({ ...approval, account }));
    return real.revokeTransactions(owner, [...approvals, ...extra], blockhash);
  };
  return { ...real, revokeTransactions };
});

test("a built transaction naming more than was chosen never reaches the wallet", async () => {
  const wallet = sendingWallet();
  openCheckup({ scan: answer(200, report({ delegates: [approval()] })) }, wallet);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: OWNER } });
  fireEvent.click(button("Check"));

  fireEvent.click(await screen.findByRole("button", { name: /^Remove/ }));
  await screen.findByText(/the transaction doesn't match what was chosen/);
  expect(wallet.sent).toEqual([]);
});
