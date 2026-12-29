import { expect, test } from "vite-plus/test";
import { deviceStorage } from "../../page/deviceStorage.ts";
import { firstChoice, rememberChoice } from "./choice.ts";
import { DEVNET, hasCredentials, labelFor, refreshEveryMs } from "./endpoint.ts";
import { searchTarget } from "./search.ts";

const stores = () => ({
  local: deviceStorage(() => localStorage),
  session: deviceStorage(() => sessionStorage),
});
const site = (search = "") => ({
  hostname: "neuronnetwork.dev",
  origin: "https://neuronnetwork.dev",
  search,
});
const KEY = "neuron-explorer-endpoint";

test.each(["https://rpc.example/?api-key=1", "https://user:pass@rpc.example", "not an address"])(
  "keeps %s for this tab only",
  (url) => {
    localStorage.setItem(KEY, "old");

    rememberChoice(url, "token", stores());

    expect([localStorage.getItem(KEY), sessionStorage.getItem(KEY)]).toEqual([null, url]);
    expect(localStorage.getItem("neuron-explorer-token")).toBeNull();
    sessionStorage.clear();
  },
);

test("remembers an address without credentials for the next visit", () => {
  rememberChoice("https://rpc.example/path", "", stores());

  expect(localStorage.getItem(KEY)).toBe("https://rpc.example/path");
  expect(sessionStorage.getItem(KEY)).toBeNull();
});

test("a visit with nothing chosen reads the live chain, not picked", () => {
  expect(firstChoice(site(), stores())).toEqual({
    endpoint: "https://neuronnetwork.dev/rpc",
    token: "",
    picked: false,
  });
});

test("a link to devnet wins over what was remembered", () => {
  localStorage.setItem(KEY, "https://rpc.example");

  expect(firstChoice(site("?network=devnet"), stores())).toMatchObject({
    endpoint: DEVNET,
    picked: true,
  });
});

test("an address with a query is private and one without is not", () => {
  expect([hasCredentials("https://a.b/?k=1"), hasCredentials("https://a.b/x")]).toEqual([
    true,
    false,
  ]);
});

test("names an address without its scheme or query", () => {
  expect(labelFor("https://rpc.example/path?api-key=1", "live")).toBe("rpc.example/path");
});

test.each(["https://user:pass@rpc.example/path", "https://user:p@ss@rpc.example/path"])(
  "never shows the password in %s",
  (url) => {
    expect(labelFor(url, "live")).toBe("rpc.example/path");
  },
);

test("refreshes a local node sooner than a public one", () => {
  expect(
    ["http://127.0.0.1:8999", "live", DEVNET].map((url) => refreshEveryMs(url, "live")),
  ).toEqual([3000, 5000, 30_000]);
});

const signature = "5K".repeat(44);
const vote = "Vote111111111111111111111111111111111111111";

test.each([
  [" #1,234_567 ", "block", "1234567"],
  [`https://solscan.io/tx/${signature}?cluster=devnet`, "tx", signature],
  [`"${vote}"`, "address", vote],
])("takes %s as a %s", (typed, kind, query) => {
  expect(searchTarget(typed)).toEqual({ kind, query });
});

test.each([
  ["hello", "unknown"],
  ["   ", "nothing"],
  ["/tx/%E0%A4%A", "unknown"],
])("takes %j as %s", (typed, kind) => {
  expect(searchTarget(typed).kind).toBe(kind);
});
