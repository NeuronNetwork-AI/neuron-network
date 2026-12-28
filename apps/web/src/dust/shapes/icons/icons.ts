import { chainLinks } from "./chainLinks.ts";
import { codeWindow } from "./codeWindow.ts";
import { galaxy } from "./galaxy.ts";
import { graphicsCard } from "./graphicsCard.ts";
import { linkedGlobe } from "./linkedGlobe.ts";
import { magnifier } from "./magnifier.ts";
import { openBook } from "./openBook.ts";
import { padlock } from "./padlock.ts";
import { pickedCard } from "./pickedCard.ts";
import { serverRacks } from "./serverRacks.ts";
import { shield } from "./shield.ts";
import { solanaBars } from "./solanaBars.ts";
import { speechBubbles } from "./speechBubbles.ts";
import { thousandCubes } from "./thousandCubes.ts";

export const ICONS = {
  chainLinks,
  codeWindow,
  galaxy,
  graphicsCard,
  linkedGlobe,
  magnifier,
  openBook,
  padlock,
  pickedCard,
  serverRacks,
  shield,
  solanaBars,
  speechBubbles,
  thousandCubes,
} as const;

export type IconName = keyof typeof ICONS;
