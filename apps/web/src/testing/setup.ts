import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vite-plus/test";
import { fakeScreen } from "./fakeScreen.ts";

beforeEach(() => {
  vi.stubGlobal("matchMedia", fakeScreen(false));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});
