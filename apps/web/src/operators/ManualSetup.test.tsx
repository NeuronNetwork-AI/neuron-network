import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { answer, renderPage } from "../testing/renderPage.tsx";
import type { FakeAnswer } from "../testing/renderPage.tsx";
import { serverRoutes } from "../testing/serverRoutes.ts";
import { OperatorsPage } from "./OperatorsPage.tsx";

const HOSTILE = '<img src=x onerror="alert(1)">';
const SMALL = { address: "SmallAddress", name: "SmolLM2", bytes: 365_666_711 };
const LARGE = { address: "LargeAddress", name: "Qwen3 4B", bytes: null };
const OWN = "http://127.0.0.1:4174";
const WRITE = `./neuron-node write --for ${OWN} --data-dir ~/neuron-operator`;
const FOLLOW = `./neuron-node follow --from ${OWN} --accept-upgrades --data-dir ~/neuron-chain`;

beforeEach(() => {
  location.hash = "";
});

async function opened(models: FakeAnswer = answer(200, { models: [SMALL, LARGE] })) {
  const reader = userEvent.setup();
  serverRoutes({ "/feed/models": models });
  renderPage(<OperatorsPage />);
  await act(() => new Promise((resolve) => setTimeout(resolve)));
  return reader;
}

const commands = () =>
  [...document.querySelectorAll("code")]
    .map((code) => code.textContent ?? "")
    .filter((text) => /neuron-node(\.exe)? (write|follow) /.test(text));
const model = (name: string) => screen.getByRole("checkbox", { name: new RegExp(name) });
const details = () => screen.getByText("Set it up by hand").closest("details");

test("on your own computer every command to run follows your own chain", async () => {
  await opened();

  expect(commands()).toHaveLength(9);
  expect(commands()).toContain(`${WRITE} --models SmallAddress,LargeAddress`);
  expect(commands()).toContain(`${FOLLOW} --models SmallAddress,LargeAddress`);
  expect(commands()).toContain(
    `${FOLLOW} --key ~/neuron-operator/operator-key.json --models SmallAddress,LargeAddress`,
  );
  expect(commands().filter((text) => /neuronnetwork\.dev|--chain-id/.test(text))).toEqual([]);
});

test("on the live site every command to run names the live site", async () => {
  vi.stubGlobal("location", { hostname: "neuronnetwork.dev", hash: "" });

  await opened();

  expect(commands()).toHaveLength(9);
  expect(commands().filter((text) => !text.includes(" https://neuronnetwork.dev "))).toEqual([]);
});

test("each model shows the memory it needs, and nothing when its size isn't known", async () => {
  await opened();

  expect(model("SmolLM2").closest("label")?.textContent).toBe(
    "SmolLM2366 MB download366 MB of free memory, or about 731 MB without a graphics card",
  );
  expect(model("Qwen3 4B").closest("label")?.textContent).toBe("Qwen3 4B");
});

test("unpicking a model leaves only the others in every command that runs models", async () => {
  const reader = await opened();

  await reader.click(model("Qwen3 4B"));

  const named = commands().filter((text) => text.endsWith(" --models SmallAddress"));
  expect(named).toHaveLength(9);
  expect(commands()).toContain(`${FOLLOW} --models SmallAddress`);
});

test("with every model picked, every command that runs models names them all", async () => {
  await opened();

  const all = commands().filter((text) => text.endsWith(" --models SmallAddress,LargeAddress"));
  expect(all).toHaveLength(9);
});

test("each computer's steps test the machine first, in the folder it writes from", async () => {
  await opened();

  const tests = [...document.querySelectorAll("code")].filter((code) =>
    / models --for /.test(code.textContent ?? ""),
  );
  expect(tests).toHaveLength(3);
  expect(tests.map((code) => code.textContent)).toContain(
    `./neuron-node models --for ${OWN} --data-dir ~/neuron-operator`,
  );
});

test("picking a model again puts it back in the command", async () => {
  const reader = await opened();
  await reader.click(model("SmolLM2"));

  await reader.click(model("SmolLM2"));

  expect(commands()).toContain(`${WRITE} --models SmallAddress,LargeAddress`);
});

test("the last model picked stays picked, and the page says why", async () => {
  const reader = await opened();
  await reader.click(model("SmolLM2"));

  await reader.click(model("Qwen3 4B"));

  expect(screen.getByText("A machine hosts at least one model.")).toBeTruthy();
  expect(commands()).toContain(`${WRITE} --models LargeAddress`);
});

test("copying takes the command for the models picked", async () => {
  const reader = await opened();
  await reader.click(model("SmolLM2"));
  const [shown] = screen.getAllByText(`${WRITE} --models LargeAddress`);
  const copyButton = shown?.closest(".cmd")?.querySelector("button");

  if (copyButton) await reader.click(copyButton);

  expect(await navigator.clipboard.readText()).toBe(`${WRITE} --models LargeAddress`);
});

test("a model is listed with its download size, when that is known", async () => {
  await opened();

  expect(screen.getByText("366 MB download")).toBeTruthy();
  expect(screen.getAllByText(/ download$/)).toHaveLength(1);
});

test("markup in a model's name is shown as text", async () => {
  await opened(answer(200, { models: [SMALL, { ...LARGE, name: HOSTILE }] }));

  expect(screen.getByText(HOSTILE)).toBeTruthy();
});

test.for([
  ["one model", answer(200, { models: [SMALL] }), `${WRITE} --models SmallAddress`],
  [
    "one model that has an address",
    answer(200, { models: [SMALL, { name: "No address" }] }),
    `${WRITE} --models SmallAddress`,
  ],
  ["no list of models", answer(200, {}), WRITE],
  ["a server that is down", () => Promise.reject(new TypeError("down")), WRITE],
] as const)("with %s there is nothing to choose", async ([, models, command]) => {
  await opened(models);

  expect(screen.queryByRole("group", { name: "Models to host" })).toBeNull();
  expect(commands()).toContain(command);
});

test("the steps by hand start out closed, and a link to them opens them", async () => {
  await opened();
  expect(details()?.open).toBe(false);

  await act(async () => {
    location.hash = "#manual";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });

  expect(details()?.open).toBe(true);
});

test("a link to another part of the page leaves the steps closed", async () => {
  await opened();

  await act(async () => {
    location.hash = "#who-h";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });

  expect(details()?.open).toBe(false);
});

test("an address that names the steps opens them as the page loads", async () => {
  vi.stubGlobal("location", { hostname: "neuronnetwork.dev", hash: "#manual" });

  await opened();

  expect(details()?.open).toBe(true);
});
