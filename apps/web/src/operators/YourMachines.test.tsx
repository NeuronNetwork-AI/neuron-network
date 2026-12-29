import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { announceWallets, fakeWallet, WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { fakeWords } from "../testing/fakeWords.ts";
import { answer, renderPage } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import { serverRoutes } from "../testing/serverRoutes.ts";
import { OperatorsPage } from "./OperatorsPage.tsx";

const MINE = "/feed/operators/mine";
const SIGN_IN = "/feed/operators/sign-in";
const SIGN_OUT = "/feed/operators/sign-out";
const SIGN_IN_BUTTON = { name: "Sign in to see your machines" };
const MACHINE = "AbcdEFGHijklMNOPqrstUVWXyz";
const CONNECT = "Connect your wallet with the button at the top of the page.";
const HOSTILE = '<img src=x onerror="alert(1)">';

const machine = (changes: object = {}) => ({
  key: MACHINE,
  status: "trial",
  written: 12,
  wrong: 1,
  ...changes,
});
const machines = (...rows: object[]) => answer(200, { machines: rows });
const words = answer(200, fakeWords("the words"));
const section = () => within(screen.getByRole("region", { name: "Your machines" }));
const wait = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));

const PASS = { pass: "secret-1", wallet: WALLET_ADDRESS, until: 4_102_444_800_000 };

function signingIn(...answers: readonly FakeAnswer[]): FakeAnswer {
  const left = [...answers];
  return () => (left.shift() ?? answer(500, {}))();
}
const signInSteps = [answer(200, fakeWords("my machines")), answer(200, PASS)] as const;
const signsIn = () => signingIn(...signInSteps);

beforeEach(() => void vi.useFakeTimers());

function opened(routes: Readonly<Record<string, FakeAnswer>>) {
  const asked = serverRoutes(routes);
  const services = renderPage(<OperatorsPage />);
  return { asked, ...services };
}

type Signs = (message: Uint8Array) => Uint8Array | Promise<Uint8Array>;
const refusing =
  (refused: string): Signs =>
  (message) => {
    if (new TextDecoder().decode(message) === refused) throw new Error("User rejected the request");
    return message;
  };

async function connected(routes: Readonly<Record<string, FakeAnswer>>, signs?: Signs) {
  const page = opened({ [SIGN_IN]: signsIn(), ...routes });
  announceWallets(fakeWallet(signs ? { signs } : {}));
  fireEvent.click(screen.getByRole("button", { name: "Connect wallet to Neuron Network" }));
  await wait(0);
  return page;
}

async function link(address: string): Promise<void> {
  fireEvent.change(section().getByLabelText("Your machine's address"), {
    target: { value: address },
  });
  fireEvent.click(section().getByRole("button", { name: "Sign and show the command" }));
  await wait(0);
}

const rows = () =>
  section()
    .queryAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    );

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

test("machines already shown stay when a later look fails", async () => {
  let looks = 0;
  const mine = () => ((looks += 1) === 1 ? machines(machine()) : answer(503, {}))();
  await connected({ [MINE]: mine });

  await wait(30_000);

  expect(looks).toBe(2);
  expect(rows()).toHaveLength(1);
});

test("forgetting the wallet takes its machines off the page and ends its sign-in", async () => {
  const { wallet, asked } = await connected({ [MINE]: machines(machine()) });

  await act(async () => wallet.forget());

  expect(rows()).toEqual([]);
  expect(localStorage.getItem("neuron.machines.pass")).toBeNull();
  expect(asked.at(-1)).toBe(`http://127.0.0.1:4174${SIGN_OUT}`);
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
