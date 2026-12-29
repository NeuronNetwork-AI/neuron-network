import { describe, expect, test, vi } from "vite-plus/test";
import { fakeWallet, WALLET_ADDRESS } from "../../testing/fakeWallet.ts";
import { GUEST_RULES, hello } from "../testing/events.ts";
import { json, stubServer } from "../testing/fakeServer.ts";
import type { Reply } from "../testing/fakeServer.ts";
import { connectedStory, press, settle, textOf, type } from "../testing/renderStory.tsx";

const MESSAGE = `Neuron Network: my profile

Name: Sam
Character: Mia, a kind girl who loves the moon
Send it into the story: yes

Wallet: ${WALLET_ADDRESS}
Chain: 3
Time: 2026-12-23T12:00:00.000Z

Signing this costs nothing and moves no funds. Your profile and wallet address are public.`;

const CHARACTER = { name: "Mia", trait: "kind", type: "girl", love: "the moon" };
const SAVED = {
  name: "Sam",
  character: { ...CHARACTER, about: "a kind girl who loves the moon" },
  visit: { state: "waiting", ahead: 1 },
};

const taking =
  (answer: Reply): Reply =>
  (asked) =>
    asked.body ? answer(asked) : json({ name: "Sam" });

const TAKEN = taking(({ body }) =>
  json(
    JSON.stringify(body).includes("signature") ? { ok: true, profile: SAVED } : { sign: MESSAGE },
  ),
);

const note = () => textOf(".bar__note");

async function add(name: string, reply: Reply, wallet = fakeWallet()) {
  vi.spyOn(Math, "random").mockReturnValue(0);
  const asked = stubServer(reply);
  await connectedStory(hello({ guests: GUEST_RULES }), wallet);
  type("Your character's name", name);
  press("Add to the story");
  await settle();
  return asked.filter(({ body }) => body !== null);
}

describe("putting a character in the story", () => {
  test("has the wallet sign exactly the server's message and sends it back", async () => {
    const signed: string[] = [];
    const wallet = fakeWallet({
      signs: (bytes) => {
        signed.push(new TextDecoder().decode(bytes));
        return bytes;
      },
    });

    const sent = await add(" Mia ", TAKEN, wallet);

    expect(signed).toEqual([MESSAGE]);
    expect(sent.map(({ body }) => body)).toEqual([
      { wallet: WALLET_ADDRESS, name: "Sam", character: CHARACTER, visit: true },
      { message: MESSAGE, signature: "CQgH" },
    ]);
    expect(note()).toBe("1 character is ahead of Mia.");
    expect(textOf(".bar__who")).toBe("Mia is a kind girl who loves the moon.");
  });

  test("asks for a name first", async () => {
    expect(await add("  ", TAKEN)).toEqual([]);
    expect(note()).toBe("Give your character a name first.");
  });

  test("asks for a longer name before the wallet has to sign", async () => {
    expect(await add("M", TAKEN)).toEqual([]);
    expect(note()).toBe("That name is too short. Use 2 letters or more.");
  });

  test("says nothing was saved when the wallet does not sign", async () => {
    const wallet = fakeWallet({ signs: () => new Uint8Array([1]) });

    expect(await add("Mia", TAKEN, wallet)).toHaveLength(1);
    expect(note()).toBe("Nothing was saved, because the wallet didn't sign it.");
  });

  test.each<[string, Reply, string]>([
    [
      "cannot be reached",
      () => Promise.reject(new TypeError("offline")),
      "That didn't go through. Check your connection and try again.",
    ],
    [
      "answers with something that is not JSON",
      () => new Response("<html>"),
      "The story isn't taking characters right now. Try again in a minute.",
    ],
    ["turns it down", () => json({ message: "<b>Full</b>." }), "<b>Full</b>."],
  ])("says so when the server %s", async (_, reply, words) => {
    await add("Mia", taking(reply));

    expect(note()).toBe(words);
  });
});
