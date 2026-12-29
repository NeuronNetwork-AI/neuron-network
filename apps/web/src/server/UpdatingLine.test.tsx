import { act, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { answer, renderPage, serverAnswers } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import { UpdatingLine } from "./UpdatingLine.tsx";

const MESSAGE = "Updating, back in a moment";
const CALL = { path: "/feed/models", timeoutMs: 90_000 };
const down = answer(503, { error: "down" });
const never: FakeAnswer = () => new Promise<Response>(() => undefined);

const line = () => screen.getByRole("status").textContent;
const wait = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));

function openWith(given: FakeAnswer) {
  serverAnswers(given);
  return renderPage(<UpdatingLine />).server;
}

beforeEach(() => void vi.useFakeTimers());

test("the message shows once a call has waited four seconds, and goes when it answers", async () => {
  let arrive: (response: Response) => void = () => undefined;
  const server = openWith(() => new Promise<Response>((resolve) => (arrive = resolve)));
  void server.read(CALL);

  await wait(3_999);
  expect(line()).toBe("");
  await wait(1);
  expect(line()).toBe(MESSAGE);
  arrive(new Response("{}"));
  await wait(0);

  expect(line()).toBe("");
});

test("the message shows when the chain is restarting, and goes by itself a minute later", async () => {
  const server = openWith(down);
  void server.read(CALL);
  await wait(0);
  expect(line()).toBe(MESSAGE);

  await wait(60_000);

  expect(line()).toBe("");
});

test("a page still gets the answer it asked for, body and all", async () => {
  const response = await openWith(down).read(CALL);

  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: "down" });
});

test("a call that fails at once reaches the page and shows no message", async () => {
  const server = openWith(() => Promise.reject(new TypeError("no network")));

  await expect(server.read(CALL)).rejects.toThrow("no network");
  await wait(0);

  expect(line()).toBe("");
});

test("a message to the model that takes long to answer isn't taken for a restart", async () => {
  const server = openWith(never);

  void server.send({ path: "/feed/chat", timeoutMs: 90_000 }, { text: "hello" });
  await wait(4_000);

  expect(line()).toBe("");
});
