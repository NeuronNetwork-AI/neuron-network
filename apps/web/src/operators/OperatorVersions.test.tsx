import { fireEvent } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import { fakeDialogs } from "../testing/fakeDialog.ts";
import { renderPage } from "../testing/renderPage.tsx";
import { serverRoutes } from "../testing/serverRoutes.ts";
import { OperatorsPage } from "./OperatorsPage.tsx";
import { connected, HOSTILE, machine, machines, MINE, rows } from "./testMachines.tsx";
import { checker, factsShown, LIST_PATH, listOf, panel, writer } from "./testOperators.ts";

async function listed(list: object): Promise<string> {
  fakeDialogs();
  serverRoutes({ [LIST_PATH]: listOf(list) });
  renderPage(<OperatorsPage />);
  const key = await panel().findByTitle(/: see its numbers$/);
  return key.closest("td")?.textContent ?? "";
}

function versionShown(): string | undefined {
  fireEvent.click(panel().getByTitle(/: see its numbers$/));
  return factsShown().find(([name]) => name === "Version")?.[1];
}

test.for([
  ["writes", { writers: [writer({ software: "0.1.0", old: true })] }, "Abcd…WXyz"],
  ["checks", { list: [checker({ software: "neuron-node 0.1.0", old: true })] }, "Node…zzzz"],
] as const)("a machine that %s and runs an older version is marked", async ([, list, key]) => {
  expect(await listed(list)).toBe(`${key}Older version 0.1.0`);
  expect(versionShown()).toBe("0.1.0, a newer one is out");
});

test("a machine that is up to date has no mark, and its version is with its numbers", async () => {
  expect(await listed({ writers: [writer({ software: "0.2.0", old: false })] })).toBe("Abcd…WXyz");
  expect(versionShown()).toBe("0.2.0");
});

test("a machine that hasn't said what it runs, or says something else, isn't guessed at", async () => {
  expect(await listed({ writers: [writer({ software: HOSTILE, old: false })] })).toBe("Abcd…WXyz");
  expect(versionShown()).toBe("Not known");
});

test("a wallet's own machine is marked too", async () => {
  vi.useFakeTimers();
  await connected({ [MINE]: machines(machine({ software: "0.1.0", old: true })) });

  expect(rows()).toEqual([["Abcd…WXyzOlder version 0.1.0", "trial", "12", "1"]]);
});
