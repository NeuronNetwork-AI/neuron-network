import { expect, test } from "vite-plus/test";
import { readPage } from "./pageFacts.ts";
import { structuredData } from "./structuredData.ts";

const pageAt = (
  address: string,
  title: string,
  body = "",
) => `<!doctype html><title>${title}</title>
  <meta name="description" content="What it says.">
  <link rel="canonical" href="https://neuronnetwork.dev${address}"><main>${body}</main>`;

function factsOf(html: string) {
  const page = readPage(html);
  if (!page) throw new Error("the page is not listed");
  return JSON.parse(structuredData(page))["@graph"];
}

test("a docs page is an article, two steps below the homepage", () => {
  const [article, trail] = factsOf(pageAt("/docs/sdk.html", "The SDK · Neuron docs"));

  expect(article).toMatchObject({
    "@type": "TechArticle",
    headline: "The SDK",
    url: "https://neuronnetwork.dev/docs/sdk.html",
    description: "What it says.",
  });
  expect(trail.itemListElement).toEqual([
    {
      "@type": "ListItem",
      position: 1,
      name: "Neuron Network",
      item: "https://neuronnetwork.dev/",
    },
    { "@type": "ListItem", position: 2, name: "Docs", item: "https://neuronnetwork.dev/docs/" },
    {
      "@type": "ListItem",
      position: 3,
      name: "The SDK",
      item: "https://neuronnetwork.dev/docs/sdk.html",
    },
  ]);
});

test("the homepage's questions are listed with the answers a reader sees, without button labels", () => {
  const faq = `<div class="faq"><details><summary>Is there a token?</summary><div class="faq__answer">
    <p>Yes.  One.</p><p><code>9qaj</code> <button>Copy</button></p><p>Check it.</p></div></details></div>`;

  const facts: { "@type": string; mainEntity?: unknown }[] = factsOf(pageAt("/", "Home", faq));

  expect(facts.find((fact) => fact["@type"] === "FAQPage")?.mainEntity).toEqual([
    {
      "@type": "Question",
      name: "Is there a token?",
      acceptedAnswer: { "@type": "Answer", text: "Yes. One. Check it. Contract address: 9qaj" },
    },
  ]);
});

test("words on a page can't close the script the facts are written in", () => {
  const page = readPage(pageAt("/story/", "&lt;/script&gt;"));

  expect(page && structuredData(page)).not.toContain("</script>");
});

test("a page kept out of search has no facts to list", () => {
  expect(readPage('<meta name="robots" content="noindex"><title>Profile</title>')).toBeNull();
});
