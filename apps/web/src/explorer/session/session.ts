import { actionsOf } from "./actions.ts";
import { createBoard } from "./board.ts";
import type { Explorer } from "./explorer.ts";
import { startExplorer } from "./start.ts";
import type { World } from "./world.ts";

export function createSession() {
  const board = createBoard();
  let running: Explorer | null = null;
  const actions = actionsOf(() => running);
  const start = (world: World) => {
    const { explorer, stop } = startExplorer(world, board);
    running = explorer;
    return () => {
      running = null;
      stop();
    };
  };
  return { board, actions, start };
}
