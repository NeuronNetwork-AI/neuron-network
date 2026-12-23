export function revealOnScroll(isStill: boolean): () => void {
  if (isStill || typeof IntersectionObserver === "undefined") return () => undefined;
  document.documentElement.classList.add("js-reveal");
  const watcher = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        target.classList.add("is-in");
        watcher.unobserve(target);
      }
    },
    { rootMargin: "0px 0px -12% 0px" },
  );
  document.querySelectorAll("[data-reveal]").forEach((element) => watcher.observe(element));
  return () => watcher.disconnect();
}
