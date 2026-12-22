(() => {
  const $ = (s, r = document) => r.querySelector(s);

  function copyOnClick(button, text) {
    const target = button.querySelector("span") ?? button;
    const label = target.textContent;
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(typeof text === "function" ? text() : text);
        target.textContent = "Copied";
      } catch {
        target.textContent = "Select and copy";
      }
      setTimeout(() => (target.textContent = label), 1500);
    });
  }

  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
  const BASE = LOCAL ? "http://127.0.0.1:4174" : "";
  const SAYS = {
    invited: "Let in. Your machine takes work by itself now.",
    waiting: "Waiting. The team has your request and hasn't let the machine in yet. Leave it running.",
    unknown: "Not known. This address hasn't asked to join. Start the machine, and check that it can reach neuronnetwork.dev.",
  };

  async function checkStatus(key) {
    let res;
    try {
      res = await fetch(`${BASE}/feed/operators/status?key=${encodeURIComponent(key)}`, { cache: "no-store", signal: AbortSignal.timeout?.(10_000) });
    } catch {
      return "The check didn't get through. Try again in a moment.";
    }
    if (res.status === 400) return "That isn't a machine's address. It is the one the program prints on its first start.";
    if (res.status === 429) return "Too many checks. Try again in a few seconds.";
    if (!res.ok) return "Requests to join aren't being taken here right now.";
    try {
      return SAYS[(await res.json()).state] ?? "The check gave an answer this page doesn't know.";
    } catch {
      return "The check gave an answer this page doesn't know.";
    }
  }

  const form = $("[data-status]");
  if (form) {
    const answer = $("[data-status-answer]", form);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      answer.hidden = false;
      answer.textContent = "Checking…";
      answer.textContent = await checkStatus(form.elements.key.value.trim());
    });
  }

  document.querySelectorAll("[data-copy-card]").forEach((b) => copyOnClick(b, () => b.parentElement.querySelector("code").textContent));
})();
