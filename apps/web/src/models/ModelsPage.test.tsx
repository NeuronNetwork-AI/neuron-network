import { act, screen } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { answer, renderPage, serverAnswers } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import { ModelsPage } from "./ModelsPage.tsx";

const HOSTILE = '<img src=x onerror="alert(1)">';

function modelWith(changes: object = {}) {
  return { id: "smol", name: "SmolLM2", line: "A small model.", hosts: 1, ...changes };
}

function listing(models: readonly object[], window = 300): FakeAnswer {
  return answer(200, { models, window });
}

function openWith(first: FakeAnswer, ...later: readonly FakeAnswer[]): string[] {
  const asked = serverAnswers(first, ...later);
  renderPage(<ModelsPage />);
  return asked;
}

test("the page says it is loading until the list arrives", () => {
  openWith(() => new Promise<Response>(() => undefined));

  expect(screen.getByText("Loading the models…")).toBeTruthy();
});

test.for([
  ["a model whose machines weren't counted says so", null, "Machines not counted right now"],
  ["a model with no machine says none hosts it", 0, "No machine hosts it now"],
  ["a model with one machine says so in the singular", 1, "1 machine hosts it now"],
  ["a model with many machines counts them", 1200, "1,200 machines host it now"],
] as const)("%s", async ([, hosts, expected]) => {
  openWith(listing([modelWith({ hosts })]));

  expect(await screen.findByText(expected)).toBeTruthy();
});

test("markup in a model's name and line is shown as text", async () => {
  openWith(listing([modelWith({ name: HOSTILE, line: HOSTILE })]));

  const heading = await screen.findByRole("heading", { level: 2 });

  expect(heading.textContent).toBe(HOSTILE);
  expect(screen.getAllByText(HOSTILE)).toHaveLength(2);
});

test("a model's id can't add anything to the terminal link", async () => {
  openWith(listing([modelWith({ id: 'a&x=1"#y' })]));

  const link = await screen.findByRole("link", { name: "Try it in the Terminal" });

  expect(link.getAttribute("href")).toBe("/terminal/?model=a%26x%3D1%22%23y");
});

test("a model the Terminal doesn't offer has no link to it, and still says no machine hosts it", async () => {
  openWith(
    listing([modelWith({ id: "9xQe", name: "Model 9xQe…VFin", line: "", chat: false, hosts: 0 })]),
  );

  expect(await screen.findByText("No machine hosts it now")).toBeTruthy();
  expect(screen.getByText("Model 9xQe…VFin")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Try it in the Terminal" })).toBeNull();
});

test("the counting window is written in minutes", async () => {
  openWith(listing([modelWith()], 600));

  expect(await screen.findByText("10")).toBeTruthy();
});

test("a chain with no model running says so", async () => {
  openWith(listing([]));

  expect(await screen.findByText("No model is running on the chain right now.")).toBeTruthy();
});

test("a server without a model list says models aren't listed", async () => {
  openWith(answer(404, {}));

  expect(await screen.findByText("The models aren't listed right now.")).toBeTruthy();
});

test.for([
  ["a list that isn't JSON", () => new Response("<html>")],
  ["a list with a model missing its name", listing([modelWith({ name: undefined })])],
  ["a server that can't be reached", () => Promise.reject(new TypeError("down"))],
] as const)("%s says on one's own machine how to start the server", async ([, given]) => {
  openWith(given);

  const advice =
    "Nothing answers at 127.0.0.1:4174. Start the terminal with readers' terminals open.";
  expect(await screen.findByText(advice)).toBeTruthy();
});

test("a failed refresh keeps the models already shown", async () => {
  vi.useFakeTimers();
  const asked = openWith(listing([modelWith()]), answer(503, {}));
  await act(() => vi.advanceTimersByTimeAsync(0));

  await act(() => vi.advanceTimersByTimeAsync(30_000));

  expect(asked).toHaveLength(2);
  expect(screen.getByRole("heading", { name: "SmolLM2" })).toBeTruthy();
});
