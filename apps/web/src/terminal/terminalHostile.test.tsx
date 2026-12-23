import { expect, test } from "vite-plus/test";
import { announceWallets, fakeWallet } from "../testing/fakeWallet.ts";
import { answer } from "../testing/renderPage.tsx";
import { settle } from "./testing/fakeStreams.ts";
import { all, click, find, openTerminal, say, texts } from "./testing/openTerminal.tsx";

const HOSTILE = '<img src=x onerror="alert(1)">';
const injected = () => all("img[onerror]").length;

test("markup in what the reader typed is shown as text", async () => {
  await openTerminal();

  await say(HOSTILE);

  expect(texts(".m--you")).toEqual([HOSTILE]);
  expect(texts(".side__list button")).toEqual([HOSTILE]);
  expect(injected()).toBe(0);
});

test.for([
  {
    where: "the model's words",
    event: { type: "text", turn: 1, text: HOSTILE },
    selector: ".m__text",
  },
  {
    where: "a finished reply",
    event: { type: "end", turn: 1, reply: HOSTILE, steps: 1 },
    selector: ".m__text",
  },
  {
    where: "the server's error",
    event: { type: "error", turn: 1, message: HOSTILE },
    selector: ".m--error",
  },
  {
    where: "why a conversation closed",
    event: { type: "closed", message: HOSTILE },
    selector: ".m--note",
  },
])("markup in $where is shown as text", async ({ event, selector }) => {
  const terminal = await openTerminal();
  await terminal.begin();

  await terminal.hear(event);

  expect(texts(selector)).toEqual([HOSTILE]);
  expect(injected()).toBe(0);
});

test("markup in a model's name and line is shown as text", async () => {
  await openTerminal({ models: [{ id: "x", name: HOSTILE, line: HOSTILE }] });

  await click(".composer__pick");

  expect(texts(".menu__about")).toEqual([HOSTILE]);
  expect(find(".composer__pick span")?.textContent).toBe(HOSTILE);
  expect(injected()).toBe(0);
});

test("markup in the live story's names and lines is shown as text", async () => {
  await openTerminal({ info: { turns: [{ n: 1, who: "lily", name: HOSTILE, line: HOSTILE }] } });

  expect(find(".card__story b")?.textContent).toBe(HOSTILE);
  expect(find(".card__story span")?.textContent).toBe(`${HOSTILE} ${HOSTILE}`);
  expect(injected()).toBe(0);
});

test("markup in a command the page doesn't know is shown as text", async () => {
  await openTerminal();

  await say("/<img/onerror=x>");

  expect(texts(".m--note")).toEqual([
    "There's no command called /<img/onerror=x>. Type /help for the list.",
  ]);
  expect(injected()).toBe(0);
});

test("markup in a saved recent conversation is shown as text", async () => {
  const turns = [{ turn: 1, text: HOSTILE, reply: HOSTILE, steps: 1 }];
  const saved = [{ id: "c9", title: HOSTILE, model: "retired", name: HOSTILE, at: 1, turns }];
  await openTerminal({ local: { "neuron.cli.recents": JSON.stringify(saved) } });

  await click(".side__list button");

  expect(texts(".m__who")).toEqual([HOSTILE]);
  expect(texts(".m__text")).toEqual([HOSTILE]);
  expect(injected()).toBe(0);
});

test("markup in the reason a holder can't sign in is shown as text", async () => {
  const holder = [answer(403, { message: HOSTILE })];
  await openTerminal({ models: [{ id: "big", name: "Big", line: "l", holders: true }], holder });
  announceWallets(fakeWallet({ name: HOSTILE }));
  await say("hello");

  await click(".wallet__pick");
  await settle();

  expect(find(".wallet__status")?.textContent).toBe(HOSTILE);
  expect(injected()).toBe(0);
});
