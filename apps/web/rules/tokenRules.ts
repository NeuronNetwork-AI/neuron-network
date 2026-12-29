type TokenRule = { readonly broken: RegExp; readonly problem: string };

const LENGTH = String.raw`(?<![\w.-])-?(?!1px\b)\d*\.?\d+(?:px|rem)\b`;

const RULES: readonly TokenRule[] = [
  {
    broken: /:.*(?:#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\()/i,
    problem: "a raw colour, use a --color token",
  },
  {
    broken: new RegExp(
      String.raw`^\s*(?:padding|margin|gap|row-gap|column-gap)[a-z-]*:.*${LENGTH}`,
    ),
    problem: "raw spacing, use a --space token",
  },
  {
    broken: new RegExp(String.raw`^\s*font(?:-size)?:.*${LENGTH}`),
    problem: "a raw text size, use a --text token",
  },
  {
    broken: new RegExp(String.raw`^\s*border-(?:[a-z]+-)*radius:.*${LENGTH}`),
    problem: "a raw corner, use a --radius token",
  },
  {
    broken: /^\s*@media.*\d(?:px|rem|em)\b/,
    problem: "a raw screen size, use a name from tokens/media.css",
  },
];

export function rawValuesIn(css: string): string[] {
  return css
    .split("\n")
    .flatMap((line, index) =>
      RULES.filter(({ broken }) => broken.test(line)).map(
        ({ problem }) => `line ${index + 1} has ${problem}`,
      ),
    );
}
