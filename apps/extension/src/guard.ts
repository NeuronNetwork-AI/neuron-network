import { checkFor } from "./addresses.ts";

if (navigator.serviceWorker?.controller) {
  window.stop();
  location.replace(chrome.runtime.getURL(`${checkFor(location.pathname)}&found=worker`));
}
