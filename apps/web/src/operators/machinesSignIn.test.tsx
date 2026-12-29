import { act, fireEvent } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { announceWallets, fakeWallet, WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { fakeWords } from "../testing/fakeWords.ts";
import { answer } from "../testing/renderPage.tsx";
import {
  MINE,
  SIGN_IN,
  SIGN_OUT,
  SIGN_IN_BUTTON,
  machine,
  machines,
  section,
  wait,
  signingIn,
  signInSteps,
  signsIn,
  opened,
  refusing,
  connected,
  rows,
} from "./testMachines.tsx";
import type { Signs } from "./testMachines.tsx";

beforeEach(() => void vi.useFakeTimers());

test("the wallet signs once when it connects, and the list is asked for without its address", async () => {
  const signed: string[] = [];
  const signs: Signs = (message) => {
    signed.push(new TextDecoder().decode(message));
    return message;
  };
  const { asked } = await connected({ [MINE]: machines(machine()) }, signs);

  await wait(60_000);

  expect(signed).toEqual(["my machines"]);
  expect(asked.filter((url) => url.endsWith(MINE))).toHaveLength(3);
  expect(asked.join(" ")).not.toContain(WALLET_ADDRESS);
});

test("a wallet that comes back on its own isn't asked to sign until the reader wants to", async () => {
  localStorage.setItem("neuron.wallet", "Testwallet");
  localStorage.setItem("neuron.wallet.address", WALLET_ADDRESS);
  const page = opened({ [MINE]: machines(machine()), [SIGN_IN]: signsIn() });
  announceWallets(fakeWallet());
  await wait(100);
  expect(page.wallet.current()?.address).toBe(WALLET_ADDRESS);
  expect(page.asked.filter((url) => url.includes("/operators/"))).toEqual([
    "http://127.0.0.1:4174/feed/operators/list",
  ]);

  fireEvent.click(section().getByRole("button", SIGN_IN_BUTTON));
  await wait(0);

  expect(rows()).toHaveLength(1);
});

test("a wallet that doesn't sign in is shown no machines, and can try again", async () => {
  await connected(
    {
      [MINE]: machines(machine()),
      [SIGN_IN]: signingIn(answer(200, fakeWords("no")), ...signInSteps),
    },
    refusing("no"),
  );
  expect(section().getByText("The wallet didn't sign, so its machines aren't shown.")).toBeTruthy();
  expect(rows()).toEqual([]);

  fireEvent.click(section().getByRole("button", SIGN_IN_BUTTON));
  await wait(0);

  expect(rows()).toHaveLength(1);
});

test("while the wallet waits for approval the page keeps saying so", async () => {
  await connected({}, () => new Promise(() => undefined));

  await wait(60_000);

  const approve = "Approve the message in your wallet. Signing it is free and moves no funds.";
  expect(section().getByText(approve)).toBeTruthy();
  expect(section().queryByRole("button", SIGN_IN_BUTTON)).toBeNull();
});

test("a sign-in the server refuses says why", async () => {
  const said = "That took too long to sign. Try again.";
  const refused = signingIn(answer(200, fakeWords("late")), answer(400, { message: said }));

  await connected({ [SIGN_IN]: refused });

  expect(section().getByText(said)).toBeTruthy();
  expect(section().getByRole("button", SIGN_IN_BUTTON)).toBeTruthy();
});

test("when the sign-in has run out, the machines go and the page asks again", async () => {
  let looks = 0;
  const mine = () => ((looks += 1) === 1 ? machines(machine()) : answer(401, {}))();
  await connected({ [MINE]: mine });

  await wait(30_000);

  expect(rows()).toEqual([]);
  expect(section().getByRole("button", SIGN_IN_BUTTON)).toBeTruthy();
  expect(localStorage.getItem("neuron.machines.pass")).toBeNull();
});

test("forgetting the wallet takes its machines off the page and ends its sign-in", async () => {
  const { wallet, asked } = await connected({ [MINE]: machines(machine()) });

  await act(async () => wallet.forget());

  expect(rows()).toEqual([]);
  expect(localStorage.getItem("neuron.machines.pass")).toBeNull();
  expect(asked.at(-1)).toBe(`http://127.0.0.1:4174${SIGN_OUT}`);
});

test("disconnecting while the wallet's window is open leaves no sign-in behind", async () => {
  let approve = () => undefined as void;
  const slowly: Signs = (message) =>
    new Promise((resolve) => {
      approve = () => resolve(message);
    });
  const { asked, wallet } = await connected({ [MINE]: machines(machine()) }, slowly);
  await act(async () => wallet.forget());

  await act(async () => approve());
  await wait(0);

  expect(localStorage.getItem("neuron.machines.pass")).toBeNull();
  expect(asked.filter((url) => url.endsWith(SIGN_IN))).toHaveLength(1);
});

test("a sign-in that arrives after disconnecting is ended on the server too", async () => {
  let arrive: (response: Response) => void = () => undefined;
  const late = () => new Promise<Response>((resolve) => (arrive = resolve));
  const steps = signingIn(signInSteps[0], late);
  const { asked, wallet } = await connected({ [SIGN_IN]: steps, [MINE]: machines(machine()) });
  await act(async () => wallet.forget());

  await act(async () => arrive(await signInSteps[1]()));
  await wait(0);

  expect(localStorage.getItem("neuron.machines.pass")).toBeNull();
  expect(asked.at(-1)).toBe(`http://127.0.0.1:4174${SIGN_OUT}`);
});
