import { expect, test, vi } from "vite-plus/test";
import { announceWallets, fakeWallet, WALLET_ADDRESS } from "../testing/fakeWallet.ts";
import { fakeWords } from "../testing/fakeWords.ts";
import { answer } from "../testing/renderPage.tsx";
import { FREE, HELD } from "./testing/fakeTerminal.ts";
import { click, find, openTerminal, say, texts } from "./testing/openTerminal.tsx";

const PAST = "2020-01-02T09:30:00Z";
const FUTURE = "2099-03-04T09:30:00Z";
const HOLD =
  "$50 of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops.";

test.for([
  { which: "with no minimum", minimum: {}, rule: "Your wallet only has to hold NEURON." },
  { which: "with a minimum and no start time", minimum: { minUsd: 50 }, rule: `Hold ${HOLD}` },
  {
    which: "whose minimum has started",
    minimum: { minUsd: 50, minFrom: PAST },
    rule: `Hold ${HOLD}`,
  },
  {
    which: "whose minimum starts later",
    minimum: { minUsd: 50, minFrom: FUTURE },
    rule: `Your wallet only has to hold NEURON. From 4 Mar, 09:30 UTC, hold ${HOLD}`,
  },
  {
    which: "whose minimum has cents",
    minimum: { minUsd: 12.5 },
    rule: "Hold $12.50 of NEURON to get in, and you keep access as long as you keep those tokens, even if the price drops.",
  },
])(
  "the list and the wallet window say what a holders' model $which asks of the wallet",
  async ({ minimum, rule }) => {
    await openTerminal({ models: [FREE, { ...HELD, ...minimum }] });

    await click(".composer__pick");
    expect(texts(".menu__about")).toEqual([
      "A small model.",
      `4 billion. It costs nothing to use. ${rule}`,
    ]);
    await click(".side__wallet button");

    expect(find(".wallet__lede")?.textContent).toBe(
      `NEURON holders can talk to our larger models at no cost. ${rule}`,
    );
  },
);

test("when the larger models ask for different amounts, the wallet window points to the list", async () => {
  const cheap = { ...HELD, minUsd: 10 };
  const dear = { ...HELD, id: "huge", name: "Huge 70B", minUsd: 500 };
  await openTerminal({ models: [FREE, cheap, dear] });

  await click(".side__wallet button");

  expect(find(".wallet__lede")?.textContent).toBe(
    "NEURON holders can talk to our larger models at no cost. The model list says what each one asks of your wallet.",
  );
});

test("the wallet window names the model that stays open to a reader with no NEURON", async () => {
  await openTerminal({ models: [HELD, FREE] });

  await click(".side__wallet button");

  expect(find(".wallet__foot")?.hidden).toBe(false);
  expect(find(".wallet__foot span")?.textContent).toBe("SmolLM2");
});

test("with no model open to everyone, the wallet window offers none", async () => {
  await openTerminal({ models: [HELD] });

  await click(".side__wallet button");

  expect(find(".wallet__foot")?.hidden).toBe(true);
});

const PASS = { pass: "secret-1", wallet: WALLET_ADDRESS, until: 4_102_444_800_000, minUsd: 50 };

async function signInWith(sign: string) {
  const signed: number[][] = [];
  const holder = [answer(200, fakeWords(sign)), answer(200, PASS)];
  const terminal = await openTerminal({ models: [HELD], holder });
  announceWallets(
    fakeWallet({
      signs: (message) => {
        signed.push([...message]);
        return message;
      },
    }),
  );
  await click(".side__wallet button");
  await click(".wallet__pick");
  return { terminal, signed };
}

test("the wallet signs the server's message byte for byte", async () => {
  const { signed, terminal } = await signInWith("Sign é\nx");

  expect(signed).toEqual([[83, 105, 103, 110, 32, 195, 169, 10, 120]]);
  expect(terminal.posted()).toEqual([
    { wallet: WALLET_ADDRESS },
    { message: "Sign é\nx", signature: "CQgH" },
  ]);
});

test("when the sign-in message can't be made, the wallets can be picked again", async () => {
  const holder = [answer(503, { message: "Try again in a moment." })];
  await openTerminal({ models: [HELD], holder });
  announceWallets(fakeWallet());
  await click(".side__wallet button");

  await click(".wallet__pick");

  expect(texts("button.wallet__pick .wallet__name")).toEqual(["Testwallet"]);
  expect(document.body.textContent).toContain("Try again in a moment.");
});

test("the pass is kept for this tab and goes with a message in its body, never its address", async () => {
  const { terminal } = await signInWith("Sign in");

  await say("hello");

  expect(sessionStorage.getItem("neuron.cli.pass")).toBe(
    `{"pass":"secret-1","wallet":"${WALLET_ADDRESS}","until":4102444800000,"minUsd":50}`,
  );
  expect(localStorage.getItem("neuron.cli.pass")).toBeNull();
  expect(terminal.posted()[2]).toEqual({ text: "hello", model: "big", pass: "secret-1" });
  expect(terminal.posts.map((post) => post.address).join(" ")).not.toContain("secret-1");
  expect(terminal.addresses.join(" ")).not.toContain("secret-1");
});

test("disconnecting the wallet forgets the pass", async () => {
  await openTerminal({
    models: [HELD],
    tab: { "neuron.cli.pass": JSON.stringify(PASS) },
  });

  await say("/wallet ");

  expect(sessionStorage.getItem("neuron.cli.pass")).toBeNull();
});

test("signing in waits longer than the minute the site holds a call through a restart", async () => {
  const waits = vi.spyOn(AbortSignal, "timeout");

  await signInWith("Sign in");

  expect(waits.mock.calls.filter(([milliseconds]) => milliseconds === 75_000)).toHaveLength(2);
});
