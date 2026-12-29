import { GITHUB, REPOSITORY, X_ACCOUNT } from "../src/chrome/links.ts";
import { pathOf, SITE_URL } from "./pageFacts.ts";
import type { PageFacts } from "./pageFacts.ts";

type Fact = { readonly "@type": string; readonly [name: string]: unknown };

const HOME = `${SITE_URL}/`;
const DOCS = `${SITE_URL}/docs/`;
const NAME = "Neuron Network";
const OWNER = { "@type": "Organization", "@id": `${HOME}#organization`, name: NAME, url: HOME };
const SITE = { "@id": `${HOME}#website` };
const LICENCE = "https://www.apache.org/licenses/LICENSE-2.0";

function shortTitle({ title }: PageFacts): string {
  return title.split(" · ")[0] ?? title;
}

function wordsOf(element: Element | null): string {
  return element?.textContent.replace(/\s+/g, " ").trim() ?? "";
}

function questionOf(entry: Element): Fact {
  const answer = [...entry.querySelectorAll(".faq__answer p:not(:has(button))")].map(wordsOf);
  const address = wordsOf(entry.querySelector(".faq__answer code"));
  const text = [...answer, ...(address ? [`Contract address: ${address}`] : [])].join(" ");
  return {
    "@type": "Question",
    name: wordsOf(entry.querySelector("summary")),
    acceptedAnswer: { "@type": "Answer", text },
  };
}

function homeFacts({ description, document }: PageFacts): Fact[] {
  const logo = `${HOME}apple-touch-icon.png`;
  const questions = [...document.querySelectorAll(".faq details")].map(questionOf);
  return [
    { ...OWNER, logo, sameAs: [GITHUB, X_ACCOUNT] },
    {
      "@type": "WebSite",
      ...SITE,
      name: NAME,
      url: HOME,
      description,
      inLanguage: "en",
      publisher: OWNER,
    },
    {
      "@type": "SoftwareSourceCode",
      name: NAME,
      codeRepository: REPOSITORY,
      license: LICENCE,
      author: OWNER,
    },
    { "@type": "FAQPage", url: HOME, mainEntity: questions },
  ];
}

function trailTo(page: PageFacts): Fact {
  const isInDocs = page.address.startsWith(DOCS) && page.address !== DOCS;
  const steps = [
    { name: NAME, item: HOME },
    ...(isInDocs ? [{ name: "Docs", item: DOCS }] : []),
    { name: shortTitle(page), item: page.address },
  ];
  return {
    "@type": "BreadcrumbList",
    itemListElement: steps.map((step, index) => ({
      "@type": "ListItem",
      position: index + 1,
      ...step,
    })),
  };
}

function pageFacts(page: PageFacts): Fact[] {
  const { address, description } = page;
  const name = shortTitle(page);
  const about = { url: address, description, inLanguage: "en", isPartOf: SITE };
  const isArticle = address.startsWith(DOCS);
  const article = { "@type": "TechArticle", headline: name, author: OWNER, publisher: OWNER };
  return [{ ...(isArticle ? article : { "@type": "WebPage", name }), ...about }, trailTo(page)];
}

export function structuredData(page: PageFacts): string {
  const graph = pathOf(page) === "/" ? homeFacts(page) : pageFacts(page);
  const text = JSON.stringify({ "@context": "https://schema.org", "@graph": graph });
  return text.replaceAll("<", "\\u003c");
}
