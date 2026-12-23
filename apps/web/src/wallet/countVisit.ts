export function countVisit(what: "wallet" | "share"): void {
  const isPublished = location.protocol === "https:";
  if (isPublished && "sendBeacon" in navigator) navigator.sendBeacon(`/hit/${what}`);
}
