import { definePlugin, defineRule } from "vite-plus/lint/plugins";

const DIRECTIVE = /^\s*(@ts-expect-error|oxlint-|\/ <reference|@vitest-environment|[@#]__PURE__)/;

const noComments = defineRule({
  meta: {
    type: "suggestion",
    messages: { comment: "Say it in a name, or in apps/web/README.md." },
  },
  createOnce: (context) => ({
    Program: () => {
      context.sourceCode
        .getAllComments()
        .filter((comment) => !DIRECTIVE.test(comment.value))
        .forEach((comment) => context.report({ messageId: "comment", loc: comment.loc }));
    },
  }),
});

export default definePlugin({ meta: { name: "house" }, rules: { "no-comments": noComments } });
