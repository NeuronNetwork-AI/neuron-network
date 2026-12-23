import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { useZoomData } from "./useZoomData.ts";

const DATA = {
  blocks: [[100, 2]],
  math: { word: "kite", x: [1], col: [-2], col_index: 0, sum: -2, patch: [[3]] },
};

async function read(answer: () => Response) {
  const load = async () => answer();
  const { result } = renderHook(() => useZoomData(load));
  await waitFor(() => expect(result.current.kind).not.toBe("loading"));
  return result.current;
}

describe("the zoom's data", () => {
  it("is read into blocks and the lit column", async () => {
    const state = await read(() => new Response(JSON.stringify(DATA)));

    expect(state).toEqual({
      kind: "ready",
      data: {
        blocks: [[100, 2]],
        math: { word: "kite", x: [1], col: [-2], litColumn: 0, sum: -2, patch: [[3]] },
      },
    });
  });

  it.each([
    ["is missing", () => new Response("", { status: 404 })],
    ["has a word for a number", () => new Response(JSON.stringify({ ...DATA, blocks: [["a"]] }))],
  ])("leaves the page still when it %s", async (_case, answer) => {
    expect(await read(answer)).toEqual({ kind: "failed" });
  });
});
