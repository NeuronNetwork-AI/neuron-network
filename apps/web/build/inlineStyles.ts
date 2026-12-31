import type { Plugin } from "vite-plus";

const STYLESHEET = /[ \t]*<link rel="stylesheet" crossorigin href="\/([^"]+)">\n?/g;

export function withStylesInside(html: string, styleAt: (file: string) => string): string {
  const styles = [...html.matchAll(STYLESHEET)].map(([, file = ""]) => styleAt(file)).join("\n");
  const page = html.replace(STYLESHEET, "");
  return page.replace("</head>", () => `<style>${styles}</style>\n  </head>`);
}

export function inlineStyles(): Plugin {
  return {
    name: "styles-inline",
    apply: "build",
    enforce: "post",
    transformIndexHtml: {
      order: "post",
      handler: (html, { bundle }) =>
        withStylesInside(html, (file) => {
          const sheet = bundle?.[file];
          if (sheet?.type !== "asset") throw new Error(`${file} was not built`);
          return String(sheet.source).trim();
        }),
    },
  };
}
