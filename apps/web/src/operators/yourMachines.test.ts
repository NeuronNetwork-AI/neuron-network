import { expect, test } from "vite-plus/test";
import { afterLook } from "./yourMachines.ts";

const machine = {
  key: "Machine",
  status: "trial",
  written: 1,
  wrong: 0,
  software: null,
  old: false,
};
const shownForA = { shownFor: "WalletA", note: null, machines: [machine], asksToSignIn: false };

test("another wallet whose machines don't load isn't shown the first wallet's", () => {
  const view = afterLook(shownForA, { kind: "failed", wallet: "WalletB" });

  expect(view.machines).toEqual([]);
  expect(view.note).toBe("Your machines didn't load. This page tries again every 30 seconds.");
});
