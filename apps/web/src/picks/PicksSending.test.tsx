import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vite-plus/test";
import { fakeWallet } from "../testing/fakeWallet.ts";
import { answer } from "../testing/renderPage.tsx";
import { dealing, down, line, markAll, press, startReading } from "./picksPage.testing.tsx";
import type { Answers, Opened } from "./picksPage.testing.tsx";

const SERVERS_MESSAGE =
  "Neuron Network: my picks on the live story\n\nLine 41: good\nLine 42: not good\nSheet: 5f\n\nWallet: 7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz\nChain: 9qaj\nTime: 2026-12-23T12:00:00.000Z\n\nSigning this costs nothing and moves no funds. Your picks and wallet address are public.";
const NOT_TAKEN = "Picks aren't being taken right now.";

async function markAndSend(given: Opened = {}) {
  const page = await startReading(given);
  await markAll("Good", "Not good");
  await press("Sign and send");
  return page;
}

function recordingWallet() {
  const signed: Uint8Array[] = [];
  const wallet = fakeWallet({
    signs: (message) => {
      signed.push(message);
      return message;
    },
  });
  return { signed, wallets: [wallet] };
}

test("the wallet signs the server's message exactly as written", async () => {
  const { signed, wallets } = recordingWallet();

  await markAndSend({ wallets, answers: { prepare: answer(200, { sign: SERVERS_MESSAGE }) } });

  await screen.findByRole("heading", { name: "Your picks are in" });
  expect(signed.map((bytes) => new TextDecoder().decode(bytes))).toEqual([
    "Neuron Network: my picks on the live story\n\nLine 41: good\nLine 42: not good\nSheet: 5f\n\nWallet: 7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz\nChain: 9qaj\nTime: 2026-12-23T12:00:00.000Z\n\nSigning this costs nothing and moves no funds. Your picks and wallet address are public.",
  ]);
});

test("the message is signed as UTF-8 bytes", async () => {
  const { signed, wallets } = recordingWallet();

  await markAndSend({ wallets, answers: { prepare: answer(200, { sign: "é\n " }) } });

  await screen.findByRole("heading", { name: "Your picks are in" });
  expect(signed.map((bytes) => [...bytes])).toEqual([[0xc3, 0xa9, 0x0a, 0x20]]);
});

test("the picks are sent, then the signed message with its signature", async () => {
  const { posted } = await markAndSend();

  await screen.findByRole("heading", { name: "Your picks are in" });
  expect(posted.slice(1)).toEqual([
    {
      wallet: "7xKpAAAAAAAAAAAAAAAAAAAAAAAAAAAA3fQz",
      sheet: "s1",
      picks: ["good", "not good"],
    },
    { message: "ten picks", signature: "CQgH" },
  ]);
});

test("accepted picks are thanked for, counted and no longer kept", async () => {
  await markAndSend();

  expect(await screen.findByText(/in the public log, signed by 7xKp…3fQz\./)).toBeTruthy();
  const link = screen.getByRole("link", { name: "See the log" });
  expect(link.getAttribute("href")).toBe("http://127.0.0.1:4174/feed/picks");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(screen.getByText("Readers have sent 4 sets of ten from 2 wallets.")).toBeTruthy();
  expect(sessionStorage.getItem("picks:s1")).toBeNull();
});

test("a wallet that doesn't sign sends no signed picks", async () => {
  const wallets = [fakeWallet({ signs: () => new Uint8Array([0]) })];

  const { posted } = await markAndSend({ wallets });

  const reason = "Nothing was sent, because the wallet didn't sign your picks.";
  expect(await screen.findByText(reason)).toBeTruthy();
  expect(posted).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Sign and send" }).hasAttribute("disabled")).toBe(
    false,
  );
});

test.for([
  ["a server that can't be reached", { prepare: down }, `${NOT_TAKEN} Try again in a minute.`],
  ["a check refused without a reason", { prepare: answer(400, {}) }, NOT_TAKEN],
  ["a check refused with a reason", { prepare: answer(400, { message: "No." }) }, "No."],
  ["signed picks refused", { submit: answer(400, { message: "Too slow." }) }, "Too slow."],
] as const)("%s leaves the picks ready to send again", async ([, answers, reason]) => {
  await markAndSend({ answers });

  expect(await screen.findByText(reason)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Line 1, Good. Change it." })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Line 2, Not good. Change it." })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Sign and send" }).hasAttribute("disabled")).toBe(
    false,
  );
});

const HELD_TOO_LONG = answer(409, { error: "sheet" });

test.for<[string, Answers]>([
  ["before signing", { prepare: HELD_TOO_LONG }],
  ["after signing", { submit: HELD_TOO_LONG }],
])("lines held too long %s send the reader back to the start", async ([, answers]) => {
  await markAndSend({ answers });

  const reason = "Those lines have timed out. Start again with ten new ones.";
  expect(await screen.findByText(reason)).toBeTruthy();
  const start = screen.getByRole("button", { name: "Read ten lines" });
  expect(start.hasAttribute("disabled")).toBe(false);
  expect(sessionStorage.getItem("picks:s1")).toBeNull();
});

test("sending twice before the first answer sends one set", async () => {
  const prepare = () => new Promise<Response>(() => undefined);
  const { posted } = await startReading({ answers: { prepare } });
  await markAll("Good", "Good");

  await userEvent.dblClick(screen.getByRole("button", { name: "Sign and send" }));

  expect(posted).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Sign and send" }).hasAttribute("disabled")).toBe(true);
});

test("reading ten more deals the next lines", async () => {
  const replies = [dealing(), dealing(line(7, { line: "A new one" }))];
  const deal = () => replies.shift()?.() ?? new Response();
  await markAndSend({ answers: { deal } });

  await userEvent.click(await screen.findByRole("button", { name: "Read ten more" }));

  expect(await screen.findByText('"A new one"')).toBeTruthy();
});

test("no more lines after sending says why beside the button", async () => {
  const replies = [dealing(), answer(429, { message: "You've read a lot of lines today." })];
  const deal = () => replies.shift()?.() ?? new Response();
  await markAndSend({ answers: { deal } });

  await userEvent.click(await screen.findByRole("button", { name: "Read ten more" }));

  expect(await screen.findByText("You've read a lot of lines today.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Your picks are in" })).toBeTruthy();
});
