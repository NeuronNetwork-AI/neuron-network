import { ADDRESS_PATTERN } from "./address.ts";
import { ADDRESS_KEY, NAME_KEY } from "./WalletMemory.ts";

export const SHOW_ADDRESS_EARLY = `try {
  const address = localStorage.getItem("${ADDRESS_KEY}") || "";
  if (localStorage.getItem("${NAME_KEY}") && /${ADDRESS_PATTERN}/.test(address)) {
    const [word, more] = document.currentScript.previousElementSibling.children;
    word.textContent = address.slice(0, 4) + "\\u2026" + address.slice(-4);
    more.textContent = "";
  }
} catch {}`;
