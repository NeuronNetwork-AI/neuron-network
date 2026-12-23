import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { vi } from "vite-plus/test";
import { browserServices } from "../page/assembleServices.ts";
import { ServicesContext } from "../page/services.ts";
import type { PageServices } from "../page/services.ts";

export type FakeAnswer = () => Response | Promise<Response>;

export function answer(status: number, body: unknown): FakeAnswer {
  return () => new Response(JSON.stringify(body), { status });
}

export function serverAnswers(first: FakeAnswer, ...later: readonly FakeAnswer[]): string[] {
  const asked: string[] = [];
  const answers = [first, ...later];
  vi.stubGlobal("fetch", async (url: string) => {
    const next = answers[Math.min(asked.length, answers.length - 1)] ?? first;
    asked.push(url);
    return next();
  });
  return asked;
}

export function renderPage(content: ReactElement): PageServices {
  const services = browserServices();
  render(<ServicesContext value={services}>{content}</ServicesContext>);
  return services;
}
