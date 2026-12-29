import { act } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { answer } from "../testing/renderPage.tsx";
import {
  MINE,
  SIGN_IN,
  SIGN_IN_BUTTON,
  MACHINE,
  CONNECT,
  HOSTILE,
  machine,
  machines,
  words,
  section,
  wait,
  opened,
  refusing,
  connected,
  link,
  rows,
} from "./testMachines.tsx";

beforeEach(() => void vi.useFakeTimers());

test("without a wallet the page asks for one and offers no form", async () => {
  const { asked } = opened({});
  await wait(0);

  expect(section().getByText(CONNECT)).toBeTruthy();
  expect(section().queryByRole("button", { name: "Sign and show the command" })).toBeNull();
  expect(asked.filter((url) => url.includes(MINE))).toEqual([]);
});

test("a wallet's machines are listed with their status and answers", async () => {
  await connected({ [MINE]: machines(machine()) });

  expect(rows()).toEqual([["Abcd…WXyz", "trial", "12", "1"]]);
  expect(section().getByText("trial").getAttribute("title")).toBe(
    "This machine is on trial, and gets a quarter of a full share of requests until it has 100 correct answers.",
  );
});

test.for([
  ["a wallet with no machines", machines(), "No machine is linked to this wallet yet."],
  [
    "a list that doesn't load",
    answer(503, {}),
    "Your machines didn't load. This page tries again every 30 seconds.",
  ],
] as const)("%s is told so", async ([, mine, said]) => {
  await connected({ [MINE]: mine });

  expect(section().getByText(said)).toBeTruthy();
  expect(section().queryByRole("table")).toBeNull();
});

test("a site where lending is closed says so without asking for a signature", async () => {
  await connected({ [SIGN_IN]: answer(404, {}) });

  expect(section().getByText("Lending with a wallet isn't open here yet.")).toBeTruthy();
  expect(section().queryByRole("button", SIGN_IN_BUTTON)).toBeNull();
});

test("machines already shown stay when a later look fails", async () => {
  let looks = 0;
  const mine = () => ((looks += 1) === 1 ? machines(machine()) : answer(503, {}))();
  await connected({ [MINE]: mine });

  await wait(30_000);

  expect(looks).toBe(2);
  expect(rows()).toHaveLength(1);
});

test("a slow list for a forgotten wallet doesn't come back onto the page", async () => {
  let arrive: (response: Response) => void = () => undefined;
  const slow = () => new Promise<Response>((resolve) => (arrive = resolve));
  const { wallet } = await connected({ [MINE]: slow });
  await act(async () => wallet.forget());

  await act(async () => arrive(await machines(machine())()));
  await wait(0);

  expect(rows()).toEqual([]);
});

test("markup in a machine's status is shown as text", async () => {
  await connected({ [MINE]: machines(machine({ status: HOSTILE })) });

  expect(section().getByText(HOSTILE)).toBeTruthy();
});

test("a signed link shows the command with the site, the signed words and the signature", async () => {
  const { asked } = await connected({ [MINE]: machines(), "/feed/operators/link": words });

  await link(`  ${MACHINE}  `);

  expect(asked.at(-1)).toBe("http://127.0.0.1:4174/feed/operators/link");
  const command = `neuron-node link --to https://neuronnetwork.dev --data-dir "<the folder you gave --data-dir>" --words dGhlIHdvcmRz --signature CQgH`;
  expect(section().getByText(command)).toBeTruthy();
});

test.for([
  [
    "a wallet that doesn't sign",
    words,
    refusing("the words"),
    "Nothing was linked, because the wallet didn't sign.",
  ],
  [
    "an address the server refuses",
    answer(400, { message: "That isn't a machine's address." }),
    undefined,
    "That isn't a machine's address.",
  ],
  ["a refusal with no reason", answer(400, {}), undefined, "That machine can't be linked here."],
  [
    "a server that gives no words to sign",
    answer(200, { sign: "the words" }),
    undefined,
    "The words to sign didn't load. Try again in a moment.",
  ],
  [
    "words to sign that don't load",
    () => new Response("<html>"),
    undefined,
    "The words to sign didn't load. Try again in a moment.",
  ],
] as const)("%s shows the reason and no command", async ([, given, signs, said]) => {
  await connected({ [MINE]: machines(), "/feed/operators/link": given }, signs);

  await link(MACHINE);

  expect(section().getByText(said)).toBeTruthy();
  expect(section().queryByText(/^neuron-node link/)).toBeNull();
});

test("linking a machine says what the wallet has to hold, by the holders' rule", async () => {
  const chat = answer(200, { models: [{ id: "smol" }, { id: "big", holders: true, minUsd: 50 }] });
  opened({ "/feed/chat": chat });
  await wait(0);

  expect(section().getByText(/^Hold \$50 of NEURON to get in/)).toBeTruthy();
});

test.for([
  ["has no model for holders", answer(200, { models: [{ id: "smol" }] })],
  ["can't be reached", () => Promise.reject(new TypeError("down"))],
] as const)("while the terminal %s, no amount is named", async ([, chat]) => {
  opened({ "/feed/chat": chat });
  await wait(0);

  expect(section().queryByText(/of NEURON to get in|Any amount counts/)).toBeNull();
});
