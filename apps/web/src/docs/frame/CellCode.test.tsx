import { render } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { CellCode } from "./CellCode.tsx";

test("a name in a table cell may break after each underscore and nowhere else", () => {
  const { container } = render(<CellCode name="challenge_window_slots" />);

  expect(container.innerHTML).toBe("<code>challenge_<wbr>window_<wbr>slots</code>");
});
