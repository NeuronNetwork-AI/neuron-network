import { expect, test } from "vite-plus/test";
import { browserServices } from "../page/assembleServices.ts";
import { keepMachinesPass, readMachinesPass } from "./machinesPass.ts";

const NEXT_YEAR = 4_102_444_800_000;

test("a sign-in is used only for the wallet it was made with", () => {
  const keeper = browserServices();

  keepMachinesPass(keeper, { pass: "secret-1", wallet: "WalletA", until: NEXT_YEAR, minUsd: null });

  expect(readMachinesPass(keeper, "WalletA")).toBe("secret-1");
  expect(readMachinesPass(keeper, "WalletB")).toBeNull();
});
