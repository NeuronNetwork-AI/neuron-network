import { COLOURS, HEIGHT, WIDTH } from "./look.ts";
import { previewWords } from "./moment.ts";
import type { Moment, PreviewWords } from "./moment.ts";

const NO_VISIT: PreviewWords = {
  title: "A reader's character in the live story",
  description: "Readers put a character of their own into a story that is written on chain, one word at a time.",
  alt: "Neuron Network. A blockchain built to run large language models.",
};
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export type SharedPage = { site: string; profilePath: string; url: string; image: string | null; moment: Moment | null };

const escaped = (text: string): string => text.replace(/[&<>"']/g, (character) => ENTITIES[character] ?? "");
const asScript = (text: string): string => JSON.stringify(text).replaceAll("<", "\\u003c");

export function sharePage({ site, profilePath, url, image, moment }: SharedPage): string {
  const words = moment ? previewWords(moment) : NO_VISIT;
  const [title, description] = [escaped(words.title), escaped(words.description)];
  const profile = `${site}${profilePath}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Neuron Network</title>
<meta name="description" content="${description}">
<meta name="robots" content="noindex">
<meta name="theme-color" content="${COLOURS.ground}">
<meta property="og:url" content="${escaped(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Neuron Network">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${escaped(image ?? `${site}/brand/og-card.png?v=5`)}">
<meta property="og:image:width" content="${WIDTH}">
<meta property="og:image:height" content="${HEIGHT}">
<meta property="og:image:alt" content="${escaped(words.alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@NeuronNetworkAI">
<link rel="canonical" href="${escaped(profile)}">
<style>html{background:${COLOURS.ground};color:${COLOURS.bone};font:16px/1.5 system-ui,sans-serif}body{margin:0;padding:48px 24px}a{color:inherit}</style>
</head>
<body>
<p><a href="${escaped(profile)}">${title}</a></p>
<script>location.replace(${asScript(profile)});</script>
</body>
</html>
`;
}
