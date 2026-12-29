import { DEVNET, networkName } from "../network/endpoint.ts";
import type { Explorer } from "./explorer.ts";
import type { ScreenBody } from "./screen.ts";

export function publish(explorer: Explorer, body: ScreenBody, sections = 0): void {
  const { state, live, directory, board } = explorer;
  const surroundings = {
    from: networkName(state.endpoint, live),
    onDevnet: state.endpoint === DEVNET,
    drawnAt: Date.now(),
    firstSection: state.sections,
    directory,
  };
  state.sections += sections;
  board.change({ screen: { ...surroundings, ...body } });
}
