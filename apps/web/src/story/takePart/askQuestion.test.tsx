import { fakeWallet, WALLET_ADDRESS } from "../../testing/fakeWallet.ts";
import { describe, expect, test } from "vite-plus/test";
import { hello } from "../testing/events.ts";
import { json, stubServer } from "../testing/fakeServer.ts";
import type { Reply } from "../testing/fakeServer.ts";
import { connectedStory, press, settle, textOf, type } from "../testing/renderStory.tsx";

const MESSAGE = `Neuron Network: a question for the live story

To: Lily
Question: Who lit the lantern?

Wallet: ${WALLET_ADDRESS}
Chain: 3
Time: 2026-12-23T12:00:00.000Z

Signing this costs nothing and moves no funds. The question is public.`;

const TAKEN: Reply = ({ body }) =>
  json(
    JSON.stringify(body).includes("signature")
      ? { ok: true, id: 1, to: "lily" }
      : { sign: MESSAGE },
  );

const note = () => textOf(".bar__note");

async function ask(question: string, reply: Reply, wallet = fakeWallet()) {
  const asked = stubServer(reply);
  await connectedStory(hello({ asks: { max: 100 } }), wallet);
  type("Your question", question);
  press("Sign and ask");
  await settle();
  return asked.filter(({ url }) => url.endsWith("/feed/ask"));
}

describe("asking the cast", () => {
  test("has the wallet sign exactly the server's message and sends it back", async () => {
    const signed: string[] = [];
    const wallet = fakeWallet({
      signs: (bytes) => {
        signed.push(new TextDecoder().decode(bytes));
        return bytes;
      },
    });

    const sent = await ask("  Who lit the lantern?  ", TAKEN, wallet);

    expect(signed).toEqual([MESSAGE]);
    expect(sent.map(({ body }) => body)).toEqual([
      { wallet: WALLET_ADDRESS, to: "lily", text: "Who lit the lantern?" },
      { message: MESSAGE, signature: "CQgH" },
    ]);
    expect(note()).toBe("Your question is in line. Lily answers on their next turn.");
  });

  test("does not send a question of only spaces", async () => {
    expect(await ask("   ", TAKEN)).toEqual([]);
    expect(note()).toBe("Write your question first.");
  });

  test("says nothing was sent when the wallet signs something else", async () => {
    const wallet = fakeWallet({ signs: () => new Uint8Array([1]) });

    const sent = await ask("Why?", TAKEN, wallet);

    expect(sent).toHaveLength(1);
    expect(note()).toBe("Nothing was sent, because the wallet didn't sign the question.");
  });

  test.each<[string, Reply, string]>([
    [
      "cannot be reached",
      () => Promise.reject(new TypeError("offline")),
      "The question didn't go through. Check your connection and send it again.",
    ],
    [
      "answers with something that is not JSON",
      () => new Response("<html>"),
      "The story isn't taking questions right now. Try again in a minute.",
    ],
    ["turns it down", () => json({ message: "<b>Wait</b> a bit." }), "<b>Wait</b> a bit."],
  ])("says so when the server %s", async (_, reply, words) => {
    await ask("Why?", reply);

    expect(note()).toBe(words);
  });
});
