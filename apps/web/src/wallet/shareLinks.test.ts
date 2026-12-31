import { expect, test } from "vite-plus/test";
import { shareLinks } from "./shareLinks.ts";

const SITE = "https://neuronnetwork.dev";

test("sharing a visit links the site and writes the post for X", () => {
  const links = shareLinks({ path: "/feed/share/abc/1", text: "Lily & Ben" }, SITE);

  expect(links).toEqual({
    page: "https://neuronnetwork.dev/feed/share/abc/1",
    postOnX:
      "https://x.com/intent/post?text=Lily%20%26%20Ben&url=https%3A%2F%2Fneuronnetwork.dev%2Ffeed%2Fshare%2Fabc%2F1",
  });
});

test("a share pointing anywhere but the share pages is refused", () => {
  expect(shareLinks({ path: "//evil.test/x", text: "" }, SITE)).toBeNull();
});
