import { ADDRESS_KEY } from "../wallet/WalletMemory.ts";
import { READER_HEADING } from "./headingText.ts";

const { title, beforeStory, afterStory } = READER_HEADING;

export const SHOW_READER_HEADING = `(() => {
  const wallet = new URLSearchParams(location.search).get("wallet");
  let mine = null;
  try { mine = localStorage.getItem("${ADDRESS_KEY}"); } catch {}
  if (!wallet || wallet === mine) return;
  const header = document.currentScript.parentElement;
  header.querySelector("h1").textContent = ${JSON.stringify(title)};
  const lead = header.querySelector(".lead");
  lead.firstChild.textContent = ${JSON.stringify(beforeStory)};
  lead.lastChild.textContent = ${JSON.stringify(afterStory)};
})();`;
